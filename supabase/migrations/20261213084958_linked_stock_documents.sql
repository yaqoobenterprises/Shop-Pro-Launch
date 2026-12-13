-- Itemized documents post stock, party balances and cash in one database transaction.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
ALTER TABLE public.party_documents ADD COLUMN stock_lines JSONB NOT NULL DEFAULT '[]'
  CHECK(jsonb_typeof(stock_lines)='array' AND jsonb_array_length(stock_lines)<=50);
ALTER TABLE public.party_documents ADD COLUMN stock_operation UUID;
CREATE UNIQUE INDEX party_document_stock_identity ON public.party_documents(organization_id,id);
ALTER TABLE public.inventory_movements ADD COLUMN document_id UUID;
ALTER TABLE public.inventory_movements ADD CONSTRAINT inventory_document_fk FOREIGN KEY(organization_id,document_id)
  REFERENCES public.party_documents(organization_id,id);
CREATE INDEX inventory_document_movements ON public.inventory_movements(organization_id,document_id) WHERE document_id IS NOT NULL;
ALTER TABLE public.inventory_movements DROP CONSTRAINT inventory_movements_kind_check;
ALTER TABLE public.inventory_movements ADD CONSTRAINT inventory_movements_kind_check
  CHECK(kind IN ('OPENING','IN','OUT','COUNT','SALE','PURCHASE','SALE_RETURN','PURCHASE_RETURN'));
CREATE FUNCTION private.post_document_stock() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE line JSONB; item public.inventory_items; quantity NUMERIC; price BIGINT; total BIGINT:=0; amount BIGINT;
  snapshot JSONB:='[]'; delta NUMERIC; reversing BOOLEAN:=false; operation UUID; movement TEXT; description TEXT;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.stock_lines IS DISTINCT FROM OLD.stock_lines OR NEW.stock_operation IS DISTINCT FROM OLD.stock_operation THEN
      RAISE EXCEPTION 'Posted document items cannot be edited; cancel and replace the document';
    END IF;
    IF OLD.voided_at IS NOT NULL OR NEW.voided_at IS NULL THEN RETURN NEW; END IF;
    reversing:=true;
  END IF;
  IF jsonb_array_length(NEW.stock_lines)=0 THEN RETURN NEW; END IF;
  IF NEW.kind NOT IN ('SALE','BILL') OR private.party_role(NEW.organization_id) IS NULL THEN RAISE EXCEPTION 'Active owner or manager access required for stock documents'; END IF;
  operation:=CASE WHEN reversing THEN gen_random_uuid() ELSE NEW.stock_operation END;
  IF operation IS NULL THEN RAISE EXCEPTION 'A stock posting identity is required'; END IF;
  -- All documents lock shared stock in UUID order, including mixed/multiple-item sales.
  PERFORM i.id FROM public.inventory_items i WHERE i.organization_id=NEW.organization_id
    AND i.id IN (SELECT NULLIF(value->>'itemId','')::UUID FROM jsonb_array_elements(NEW.stock_lines)) ORDER BY i.id FOR UPDATE;
  FOR line IN SELECT value FROM jsonb_array_elements(NEW.stock_lines) LOOP
    quantity:=private.inventory_number(line->>'quantity'); price:=private.inventory_number(line->>'unitPriceMinor',true)::BIGINT;
    IF quantity<=0 THEN RAISE EXCEPTION 'Quantity must be greater than zero'; END IF;
    amount:=round(quantity*price)::BIGINT; total:=total+amount;
    IF total>999999999999 THEN RAISE EXCEPTION 'Document total exceeds the supported amount'; END IF;
    description:=btrim(COALESCE(line->>'description',line->>'name',''));
    IF NULLIF(line->>'itemId','') IS NOT NULL THEN
      SELECT * INTO item FROM public.inventory_items WHERE organization_id=NEW.organization_id AND id=(line->>'itemId')::UUID;
      IF NOT FOUND OR NOT item.active THEN RAISE EXCEPTION 'Inventory item is missing or archived; restore it before posting'; END IF;
      delta:=quantity*CASE WHEN NEW.kind='SALE' THEN -1 ELSE 1 END*CASE WHEN reversing THEN -1 ELSE 1 END;
      IF item.quantity+delta<0 THEN RAISE EXCEPTION 'Not enough stock for %',item.name; END IF;
      IF item.quantity+delta>999999999.999 THEN RAISE EXCEPTION 'Stock exceeds the supported quantity'; END IF;
      UPDATE public.inventory_items stock SET quantity=stock.quantity+delta,version=stock.version+1,updated_at=now()
        WHERE stock.organization_id=NEW.organization_id AND stock.id=item.id RETURNING stock.* INTO item;
      movement:=CASE WHEN NEW.kind='SALE' THEN CASE WHEN reversing THEN 'SALE_RETURN' ELSE 'SALE' END
        ELSE CASE WHEN reversing THEN 'PURCHASE_RETURN' ELSE 'PURCHASE' END END;
      INSERT INTO public.inventory_movements(organization_id,item_id,operation,kind,change,balance,note,created_by,document_id)
        VALUES(NEW.organization_id,item.id,operation,movement,delta,item.quantity,
          concat(CASE WHEN reversing THEN 'Cancelled ' ELSE '' END,CASE WHEN NEW.kind='SALE' THEN 'Sale' ELSE 'Purchase' END,' · ',COALESCE(NULLIF(NEW.reference,''),NEW.id::TEXT)),auth.uid(),NEW.id);
      description:=item.name;
    ELSIF length(description) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'A service description is required';
    END IF;
    snapshot:=snapshot||jsonb_build_array(jsonb_build_object('itemId',NULLIF(line->>'itemId',''),'name',description,
      'unit',CASE WHEN NULLIF(line->>'itemId','') IS NOT NULL THEN item.unit ELSE 'service' END,
      'quantity',quantity::TEXT,'unitPriceMinor',price::TEXT,'totalMinor',amount::TEXT));
  END LOOP;
  IF total<>NEW.amount_minor THEN RAISE EXCEPTION 'Item total does not match the document amount'; END IF;
  IF NOT reversing THEN NEW.stock_lines:=snapshot; END IF;
  RETURN NEW;
END $$;
-- A deferred FK permits atomic stock posting in the BEFORE trigger, including the snapshot.
ALTER TABLE public.inventory_movements DROP CONSTRAINT inventory_document_fk;
ALTER TABLE public.inventory_movements ADD CONSTRAINT inventory_document_fk FOREIGN KEY(organization_id,document_id)
  REFERENCES public.party_documents(organization_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE TRIGGER party_document_stock BEFORE INSERT OR UPDATE ON public.party_documents FOR EACH ROW EXECUTE FUNCTION private.post_document_stock();
CREATE FUNCTION private.party_stock_write(shop UUID,op UUID,data JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.party_contacts; d public.party_documents; p public.party_payments; saved public.party_operations;
  intent JSONB:=jsonb_build_object('action','DOCUMENT','data',data); result JSONB; paid BIGINT; day DATE; due DATE;
BEGIN
  IF private.party_role(shop) IS NULL THEN RAISE EXCEPTION 'Active owner or manager access required'; END IF;
  IF op IS NULL OR data IS NULL OR jsonb_typeof(data)<>'object' OR jsonb_typeof(data->'lines') IS DISTINCT FROM 'array'
    OR jsonb_array_length(data->'lines') NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Add between 1 and 50 document lines'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(shop::TEXT||op::TEXT,0));
  SELECT * INTO saved FROM public.party_operations WHERE organization_id=shop AND operation=op;
  IF FOUND THEN
    IF saved.actor<>auth.uid() OR saved.intent<>intent THEN RAISE EXCEPTION 'Operation already used with different details'; END IF;
    RETURN saved.result;
  END IF;
  SELECT * INTO c FROM public.party_contacts WHERE organization_id=shop AND id=(data->>'partyId')::UUID FOR UPDATE;
  IF NOT FOUND OR NOT c.active THEN RAISE EXCEPTION 'Active customer or supplier not found'; END IF;
  day:=private.party_date(shop,data->>'date'); due:=NULLIF(data->>'dueDate','')::DATE;
  IF due IS NOT NULL AND due<day THEN RAISE EXCEPTION 'Due date must be on or after the document date'; END IF;
  paid:=CASE WHEN COALESCE(data->>'paidMinor','0')='0' THEN 0 ELSE private.party_amount(data->>'paidMinor') END;
  INSERT INTO public.party_documents(organization_id,party_id,kind,amount_minor,business_date,due_date,reference,note,created_by,stock_lines,stock_operation)
    VALUES(shop,c.id,CASE WHEN c.kind='CUSTOMER' THEN 'SALE' ELSE 'BILL' END,private.party_amount(data->>'amountMinor'),day,due,
      btrim(COALESCE(data->>'reference','')),COALESCE(data->>'note',''),auth.uid(),data->'lines',op) RETURNING * INTO d;
  IF paid>d.amount_minor THEN RAISE EXCEPTION 'Amount paid cannot exceed the document total'; END IF;
  IF paid>0 THEN
    INSERT INTO public.party_payments(organization_id,party_id,amount_minor,account_id,business_date,reference,note,created_by)
      VALUES(shop,c.id,paid,(data->>'accountId')::UUID,day,d.reference,d.note,auth.uid()) RETURNING * INTO p;
    PERFORM private.party_cash(p,c.kind); PERFORM private.party_allocate(shop,c.id,p.id,d.id,paid);
  END IF;
  result:=private.party_contact_json(c);
  INSERT INTO public.party_operations(organization_id,operation,actor,intent,result) VALUES(shop,op,auth.uid(),intent,result);
  RETURN result;
END $$;
CREATE FUNCTION public.party_stock_write(p_org UUID,p_operation UUID,p_data JSONB) RETURNS JSONB LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT private.party_stock_write(p_org,p_operation,p_data);
$$;
ALTER FUNCTION private.party_read(UUID,JSONB) RENAME TO party_read_credit;
CREATE FUNCTION private.party_read(shop UUID,query JSONB) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result JSONB; documents JSONB;
BEGIN
  result:=private.party_read_credit(shop,query);
  IF query ? 'partyId' THEN
    SELECT COALESCE(jsonb_agg(entry.value||jsonb_build_object('lines',d.stock_lines) ORDER BY entry.ordinality),'[]') INTO documents
      FROM jsonb_array_elements(result->'documents') WITH ORDINALITY entry(value,ordinality)
      JOIN public.party_documents d ON d.organization_id=shop AND d.id=(entry.value->>'id')::UUID;
    result:=jsonb_set(result,'{documents}',documents);
  END IF;
  RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.party_read(p_org UUID,p_query JSONB DEFAULT '{}') RETURNS JSONB
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT private.party_read(p_org,p_query); $$;
REVOKE ALL ON FUNCTION private.post_document_stock(),private.party_stock_write(UUID,UUID,JSONB),public.party_stock_write(UUID,UUID,JSONB),
  private.party_read_credit(UUID,JSONB),private.party_read(UUID,JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.party_stock_write(UUID,UUID,JSONB),public.party_stock_write(UUID,UUID,JSONB),private.party_read(UUID,JSONB) TO authenticated;
