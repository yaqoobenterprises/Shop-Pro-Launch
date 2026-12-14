-- Review only. Apply to production only after a verified backup and explicit approval.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

ALTER TABLE public.inventory_items
  ADD COLUMN selling_price_paisa bigint NOT NULL DEFAULT 0 CHECK(selling_price_paisa BETWEEN 0 AND 99999999999999),
  ADD COLUMN minimum_quantity numeric(20,4) NOT NULL DEFAULT 0 CHECK(minimum_quantity>=0),
  ADD COLUMN purchase_unit text NOT NULL DEFAULT 'pack' CHECK(length(purchase_unit) BETWEEN 1 AND 40),
  ADD COLUMN purchase_factor numeric(20,4) NOT NULL DEFAULT 1 CHECK(purchase_factor>0);

CREATE FUNCTION private.save_shop_item(target_shop uuid,item_key uuid,item_kind text,item_name text,item_unit text,recipe jsonb,settings jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM private.lock_inventory(target_shop);
 PERFORM private.save_inventory_item(target_shop,item_key,item_kind,item_name,item_unit,recipe);
 UPDATE public.inventory_items SET selling_price_paisa=(settings->>'selling_price_paisa')::bigint,
   minimum_quantity=(settings->>'minimum_quantity')::numeric,purchase_unit=settings->>'purchase_unit',purchase_factor=(settings->>'purchase_factor')::numeric
   WHERE organization_id=target_shop AND id=item_key;
 RETURN item_key;
END $$;
CREATE FUNCTION public.save_shop_item(target_shop uuid,item_key uuid,item_kind text,item_name text,item_unit text,recipe jsonb,settings jsonb)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.save_shop_item(target_shop,item_key,item_kind,item_name,item_unit,recipe,settings); $$;
REVOKE ALL ON FUNCTION private.save_shop_item(uuid,uuid,text,text,text,jsonb,jsonb),public.save_shop_item(uuid,uuid,text,text,text,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.save_shop_item(uuid,uuid,text,text,text,jsonb,jsonb),public.save_shop_item(uuid,uuid,text,text,text,jsonb,jsonb) TO authenticated;

-- A payment settles the party's oldest due documents atomically. A retry never creates a second receipt.
CREATE FUNCTION private.settle_party_due(target_shop uuid,payment_key uuid,payload jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.inventory_parties; p public.party_payments; saved public.party_operations; doc record;
 amount bigint; available bigint; outstanding bigint; day date;
BEGIN
 PERFORM private.lock_inventory(target_shop);
 SELECT * INTO saved FROM public.party_operations WHERE organization_id=target_shop AND operation=payment_key;
 IF FOUND THEN
   IF saved.actor<>auth.uid() OR saved.intent<>payload THEN RAISE EXCEPTION 'Payment reference already used'; END IF;
   RETURN payment_key;
 END IF;
 SELECT * INTO c FROM public.inventory_parties WHERE organization_id=target_shop AND id=(payload->>'party_id')::uuid AND active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active customer or supplier'; END IF;
 amount:=private.party_amount(payload->>'amount'); day:=private.party_date(target_shop,payload->>'date');
 SELECT coalesce(sum(remaining_minor),0) INTO outstanding FROM private.party_document_balances
   WHERE organization_id=target_shop AND party_id=c.id AND voided_at IS NULL AND business_date<=day;
 IF amount>outstanding THEN RAISE EXCEPTION 'Payment exceeds the amount due on this date'; END IF;
 INSERT INTO public.party_payments(id,organization_id,party_id,amount_minor,account_id,business_date,created_by)
   VALUES(payment_key,target_shop,c.id,amount,(payload->>'account_id')::uuid,day,auth.uid()) RETURNING * INTO p;
 PERFORM private.party_cash(p,c.kind);
 available:=amount;
 FOR doc IN SELECT id,remaining_minor FROM private.party_document_balances WHERE organization_id=target_shop AND party_id=c.id
   AND voided_at IS NULL AND remaining_minor>0 AND business_date<=day ORDER BY business_date,created_at,id LOOP
   PERFORM private.party_allocate(target_shop,c.id,p.id,doc.id,least(available,doc.remaining_minor));
   available:=available-least(available,doc.remaining_minor); EXIT WHEN available=0;
 END LOOP;
 INSERT INTO public.party_operations(organization_id,operation,actor,intent,result) VALUES(target_shop,payment_key,auth.uid(),payload,to_jsonb(payment_key));
 RETURN payment_key;
END $$;
CREATE FUNCTION public.settle_party_due(target_shop uuid,payment_key uuid,payload jsonb) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.settle_party_due(target_shop,payment_key,payload); $$;
REVOKE ALL ON FUNCTION private.settle_party_due(uuid,uuid,jsonb),public.settle_party_due(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.settle_party_due(uuid,uuid,jsonb),public.settle_party_due(uuid,uuid,jsonb) TO authenticated;

-- New expense bills are incurred on the document date; payments remain separate cash movements.
CREATE FUNCTION private.record_business_bill(target_shop uuid,document_key uuid,payload jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.inventory_parties; d public.party_documents; p public.party_payments; saved public.party_operations;
 amount bigint; paid bigint; day date; due date;
BEGIN
 PERFORM private.lock_inventory(target_shop);
 SELECT * INTO saved FROM public.party_operations WHERE organization_id=target_shop AND operation=document_key;
 IF FOUND THEN
   IF saved.actor<>auth.uid() OR saved.intent<>payload THEN RAISE EXCEPTION 'Bill reference already used'; END IF;
   RETURN document_key;
 END IF;
 SELECT * INTO c FROM public.inventory_parties WHERE organization_id=target_shop AND id=(payload->>'party_id')::uuid AND kind='vendor' AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active supplier or bill payee'; END IF;
 amount:=private.party_amount(payload->>'amount'); paid:=coalesce((payload->>'paid')::bigint,0);
 day:=private.party_date(target_shop,payload->>'date'); due:=nullif(payload->>'due_date','')::date;
 IF paid<0 OR paid>amount OR (paid=0 AND nullif(payload->>'account_id','') IS NOT NULL) THEN RAISE EXCEPTION 'Invalid amount paid'; END IF;
 INSERT INTO public.party_documents(id,organization_id,party_id,kind,amount_minor,business_date,due_date,reference,note,created_by)
 VALUES(document_key,target_shop,c.id,'BILL',amount,day,due,coalesce(payload->>'reference','Expense'),coalesce(payload->>'note',''),auth.uid()) RETURNING * INTO d;
 IF paid>0 THEN
   INSERT INTO public.party_payments(id,organization_id,party_id,amount_minor,account_id,business_date,created_by)
   VALUES(document_key,target_shop,c.id,paid,(payload->>'account_id')::uuid,day,auth.uid()) RETURNING * INTO p;
   PERFORM private.party_cash(p,c.kind); PERFORM private.party_allocate(target_shop,c.id,p.id,d.id,paid);
 END IF;
 INSERT INTO public.party_operations(organization_id,operation,actor,intent,result) VALUES(target_shop,document_key,auth.uid(),payload,to_jsonb(document_key));
 RETURN document_key;
END $$;
CREATE FUNCTION public.record_business_bill(target_shop uuid,document_key uuid,payload jsonb) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.record_business_bill(target_shop,document_key,payload); $$;
REVOKE ALL ON FUNCTION private.record_business_bill(uuid,uuid,jsonb),public.record_business_bill(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.record_business_bill(uuid,uuid,jsonb),public.record_business_bill(uuid,uuid,jsonb) TO authenticated;

CREATE TABLE public.ticket_bookings (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES public.organizations(id),
 ticket_paisa bigint NOT NULL CHECK(ticket_paisa>0),fee_paisa bigint NOT NULL CHECK(fee_paisa>0),
 supplier_bill_id uuid NOT NULL REFERENCES public.party_documents(id),request_data jsonb NOT NULL,
 FOREIGN KEY(organization_id,id) REFERENCES public.inventory_documents(organization_id,id)
);
ALTER TABLE public.ticket_bookings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ticket_bookings FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.ticket_bookings TO authenticated;
CREATE POLICY ticket_shop_read ON public.ticket_bookings FOR SELECT TO authenticated USING(private.is_org_member(organization_id));
CREATE FUNCTION private.record_ticket_booking(target_shop uuid,document_key uuid,payload jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item_key uuid := md5(target_shop::text||':ticket-service')::uuid; saved public.ticket_bookings;
 ticket bigint; fee bigint; supplier uuid; day date; due date;
BEGIN
 PERFORM private.lock_inventory(target_shop);
 SELECT * INTO saved FROM public.ticket_bookings WHERE id=document_key;
 IF FOUND THEN
   IF saved.organization_id<>target_shop OR saved.request_data<>payload THEN RAISE EXCEPTION 'Ticket reference already used'; END IF;
   RETURN document_key;
 END IF;
 ticket:=private.party_amount(payload->>'ticket'); fee:=private.party_amount(payload->>'fee');
 supplier:=(payload->>'supplier_id')::uuid; day:=private.party_date(target_shop,payload->>'date'); due:=nullif(payload->>'due_date','')::date;
 IF NOT EXISTS(SELECT 1 FROM public.inventory_parties WHERE organization_id=target_shop AND id=supplier AND kind='vendor' AND active) THEN RAISE EXCEPTION 'Choose the ticket supplier'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.inventory_items WHERE organization_id=target_shop AND id=item_key) THEN
   PERFORM private.save_inventory_item(target_shop,item_key,'service','Ticket booking','ticket','[]');
 END IF;
 PERFORM private.record_inventory_document(target_shop,document_key,jsonb_build_object('kind','sale','business_date',day,'due_date',due,
   'party_id',nullif(payload->>'customer_id',''),'reference',payload->>'reference','note','Ticket booking',
   'paid_paisa',(payload->>'received')::bigint,'account_id',nullif(payload->>'account_id',''),
   'lines',jsonb_build_array(jsonb_build_object('item_id',item_key,'quantity','1','unit_price_paisa',ticket+fee))));
 INSERT INTO public.party_documents(id,organization_id,party_id,kind,amount_minor,business_date,reference,note,created_by)
 VALUES(document_key,target_shop,supplier,'BILL',ticket,day,'Ticket supplier','Pass-through ticket cost',auth.uid());
 INSERT INTO public.ticket_bookings(id,organization_id,ticket_paisa,fee_paisa,supplier_bill_id,request_data)
 VALUES(document_key,target_shop,ticket,fee,document_key,payload);
 RETURN document_key;
END $$;
CREATE FUNCTION public.record_ticket_booking(target_shop uuid,document_key uuid,payload jsonb) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.record_ticket_booking(target_shop,document_key,payload); $$;
REVOKE ALL ON FUNCTION private.record_ticket_booking(uuid,uuid,jsonb),public.record_ticket_booking(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.record_ticket_booking(uuid,uuid,jsonb),public.record_ticket_booking(uuid,uuid,jsonb) TO authenticated;

CREATE FUNCTION private.save_shop_party(target_shop uuid,party_key uuid,party_kind text,party_name text,party_phone text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM private.lock_inventory(target_shop);
 PERFORM private.save_inventory_party(target_shop,party_key,party_kind,party_name);
 UPDATE public.inventory_parties SET phone=btrim(party_phone),version=version+CASE WHEN phone IS DISTINCT FROM btrim(party_phone) THEN 1 ELSE 0 END
 WHERE organization_id=target_shop AND id=party_key;
 RETURN party_key;
END $$;
CREATE FUNCTION public.save_shop_party(target_shop uuid,party_key uuid,party_kind text,party_name text,party_phone text) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.save_shop_party(target_shop,party_key,party_kind,party_name,party_phone); $$;
REVOKE ALL ON FUNCTION private.save_shop_party(uuid,uuid,text,text,text),public.save_shop_party(uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.save_shop_party(uuid,uuid,text,text,text),public.save_shop_party(uuid,uuid,text,text,text) TO authenticated;
-- Future non-sale income is marked explicitly; historical entries are not reclassified.
ALTER TABLE public.transaction_drafts ADD COLUMN entry_origin text CHECK(entry_origin IS NULL OR entry_origin='other_income');
ALTER TABLE public.transactions ADD COLUMN entry_origin text CHECK(entry_origin IS NULL OR entry_origin='other_income');
CREATE FUNCTION private.shop_entry_origin() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.entry_origin IS NULL THEN
  SELECT d.entry_origin INTO NEW.entry_origin FROM public.transaction_drafts d
  WHERE d.organization_id=NEW.organization_id AND 'draft-'||d.id::text=NEW.idempotency_key;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.shop_entry_origin() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER shop_entry_origin BEFORE INSERT ON public.transactions FOR EACH ROW EXECUTE FUNCTION private.shop_entry_origin();

NOTIFY pgrst,'reload schema';
COMMIT;
