-- Inventory only: these records never post cashbook income, expenses or account balances.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
CREATE TABLE public.inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL REFERENCES public.organizations(id),
  name TEXT NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100), sku TEXT NOT NULL DEFAULT '' CHECK(length(sku)<=40),
  category TEXT NOT NULL CHECK(category IN ('PAPER','STAMP_PAPER','STATIONERY','CONSUMABLE','OTHER')),
  unit TEXT NOT NULL CHECK(length(btrim(unit)) BETWEEN 1 AND 20), quantity NUMERIC(15,3) NOT NULL DEFAULT 0 CHECK(quantity BETWEEN 0 AND 999999999.999),
  minimum NUMERIC(15,3) NOT NULL DEFAULT 0 CHECK(minimum BETWEEN 0 AND 999999999.999), cost_minor BIGINT NOT NULL DEFAULT 0 CHECK(cost_minor>=0),
  price_minor BIGINT NOT NULL DEFAULT 0 CHECK(price_minor>=0), notes TEXT NOT NULL DEFAULT '' CHECK(length(notes)<=500),
  active BOOLEAN NOT NULL DEFAULT true, version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(organization_id,id)
);
CREATE UNIQUE INDEX inventory_sku_unique ON public.inventory_items(organization_id,lower(btrim(sku))) WHERE btrim(sku)<>'';
CREATE INDEX inventory_items_page ON public.inventory_items(organization_id,lower(name),id);
CREATE TABLE public.inventory_movements (
  sequence BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, organization_id UUID NOT NULL,
  item_id UUID NOT NULL, operation UUID NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('OPENING','IN','OUT','COUNT')),
  change NUMERIC(15,3) NOT NULL CHECK(change<>0), balance NUMERIC(15,3) NOT NULL CHECK(balance>=0),
  note TEXT NOT NULL CHECK(length(note) BETWEEN 1 AND 500), created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(organization_id,item_id) REFERENCES public.inventory_items(organization_id,id)
);
CREATE INDEX inventory_movement_page ON public.inventory_movements(organization_id,item_id,sequence DESC);
CREATE TABLE public.inventory_operations (
  organization_id UUID NOT NULL REFERENCES public.organizations(id), operation UUID NOT NULL, actor UUID NOT NULL,
  intent JSONB NOT NULL, result JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(organization_id,operation)
);
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_operations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inventory_items,public.inventory_movements,public.inventory_operations FROM anon,authenticated;

CREATE FUNCTION private.inventory_role(shop UUID) RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT m.role::TEXT FROM public.organization_members m JOIN auth.users u ON u.id=m.user_id
  WHERE m.organization_id=shop AND m.user_id=auth.uid() AND m.is_active
    AND m.role::TEXT IN ('OWNER','MANAGER','CASHIER') AND u.deleted_at IS NULL
    AND (u.banned_until IS NULL OR u.banned_until<now()) AND private.current_user_meets_mfa_requirement()
    AND EXISTS(SELECT 1 FROM auth.sessions s WHERE s.user_id=u.id AND s.id::TEXT=auth.jwt()->>'session_id'
      AND (s.not_after IS NULL OR s.not_after>now())) LIMIT 1;
$$;
CREATE POLICY inventory_items_scope ON public.inventory_items FOR SELECT TO authenticated USING(private.inventory_role(organization_id) IS NOT NULL);
CREATE POLICY inventory_movements_scope ON public.inventory_movements FOR SELECT TO authenticated USING(private.inventory_role(organization_id) IN ('OWNER','MANAGER'));
CREATE POLICY inventory_operations_scope ON public.inventory_operations FOR SELECT TO authenticated USING(private.inventory_role(organization_id) IN ('OWNER','MANAGER'));

CREATE FUNCTION private.inventory_item_json(item public.inventory_items, costs BOOLEAN) RETURNS JSONB LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT jsonb_build_object('id',item.id,'name',item.name,'sku',item.sku,'category',item.category,'unit',item.unit,
   'quantity',item.quantity::TEXT,'minimum',item.minimum::TEXT,'costMinor',CASE WHEN costs THEN item.cost_minor::TEXT ELSE NULL END,
   'priceMinor',item.price_minor::TEXT,'notes',item.notes,'active',item.active,'version',item.version);
$$;
CREATE FUNCTION private.inventory_number(value TEXT, money BOOLEAN DEFAULT false) RETURNS NUMERIC LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
  IF value IS NULL OR (money AND value !~ '^[0-9]{1,12}$') OR (NOT money AND value !~ '^[0-9]{1,9}([.][0-9]{1,3})?$') THEN
    RAISE EXCEPTION 'Enter a valid non-negative amount or quantity (at most three quantity decimals)';
  END IF;
  RETURN value::NUMERIC;
END;
$$;
CREATE FUNCTION private.inventory_write(shop UUID, op UUID, action TEXT, data JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE role_name TEXT:=private.inventory_role(shop); item public.inventory_items; saved public.inventory_operations;
  intent JSONB:=jsonb_build_object('action',action,'data',data); result JSONB; old_quantity NUMERIC; delta NUMERIC:=0; note TEXT;
BEGIN
  IF role_name IS NULL OR role_name NOT IN ('OWNER','MANAGER') THEN RAISE EXCEPTION 'Active owner or manager access required'; END IF;
  IF op IS NULL OR data IS NULL OR jsonb_typeof(data)<>'object' OR action NOT IN ('CREATE','EDIT','IN','OUT','COUNT','ARCHIVE','RESTORE') THEN RAISE EXCEPTION 'Invalid inventory operation'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(shop::TEXT||op::TEXT,0));
  SELECT * INTO saved FROM public.inventory_operations WHERE organization_id=shop AND operation=op;
  IF FOUND THEN
    IF saved.actor<>auth.uid() OR saved.intent<>intent THEN RAISE EXCEPTION 'Operation already used with different details'; END IF;
    RETURN saved.result;
  END IF;
  IF action='CREATE' THEN
    INSERT INTO public.inventory_items(organization_id,name,sku,category,unit,quantity,minimum,cost_minor,price_minor,notes)
    VALUES(shop,btrim(data->>'name'),btrim(COALESCE(data->>'sku','')),data->>'category',btrim(data->>'unit'),
      private.inventory_number(data->>'quantity'),private.inventory_number(data->>'minimum'),
      private.inventory_number(data->>'costMinor',true)::BIGINT,private.inventory_number(data->>'priceMinor',true)::BIGINT,COALESCE(data->>'notes','')) RETURNING * INTO item;
    delta:=item.quantity; note:='Opening stock';
  ELSE
    SELECT * INTO item FROM public.inventory_items WHERE organization_id=shop AND id=(data->>'id')::UUID FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Inventory item not found'; END IF;
    IF action<>'RESTORE' AND NOT item.active THEN RAISE EXCEPTION 'Restore this item before changing it'; END IF;
    IF action IN ('EDIT','COUNT','ARCHIVE','RESTORE') AND (data->>'version' IS NULL OR (data->>'version') !~ '^[0-9]{1,9}$' OR (data->>'version')::INTEGER<>item.version) THEN RAISE EXCEPTION 'Item changed. Reload and review the latest stock'; END IF;
    old_quantity:=item.quantity;
    IF action='EDIT' THEN
      IF btrim(data->>'unit') IS DISTINCT FROM item.unit AND EXISTS(SELECT 1 FROM public.inventory_movements WHERE organization_id=shop AND item_id=item.id) THEN RAISE EXCEPTION 'A unit cannot change after stock history exists'; END IF;
      UPDATE public.inventory_items SET name=btrim(data->>'name'),sku=btrim(COALESCE(data->>'sku','')),category=data->>'category',unit=btrim(data->>'unit'),
        minimum=private.inventory_number(data->>'minimum'),cost_minor=private.inventory_number(data->>'costMinor',true)::BIGINT,
        price_minor=private.inventory_number(data->>'priceMinor',true)::BIGINT,notes=COALESCE(data->>'notes',''),version=version+1,updated_at=now()
        WHERE organization_id=shop AND id=item.id RETURNING * INTO item;
    ELSIF action IN ('ARCHIVE','RESTORE') THEN
      IF action='ARCHIVE' AND item.quantity<>0 THEN RAISE EXCEPTION 'Stock must be zero before archiving an item'; END IF;
      UPDATE public.inventory_items SET active=(action='RESTORE'),version=version+1,updated_at=now() WHERE organization_id=shop AND id=item.id RETURNING * INTO item;
    ELSE
      note:=btrim(COALESCE(data->>'note',''));
      IF length(note) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'A stock movement reason is required'; END IF;
      delta:=private.inventory_number(data->>'quantity');
      IF action<>'COUNT' AND delta<=0 THEN RAISE EXCEPTION 'Quantity must be greater than zero'; END IF;
      IF action='OUT' THEN delta:=-delta; ELSIF action='COUNT' THEN delta:=delta-item.quantity; END IF;
      IF delta=0 THEN RAISE EXCEPTION 'The count already matches the recorded stock'; END IF;
      IF item.quantity+delta<0 THEN RAISE EXCEPTION 'Not enough stock for this movement'; END IF;
      UPDATE public.inventory_items SET quantity=quantity+delta,version=version+1,updated_at=now() WHERE organization_id=shop AND id=item.id RETURNING * INTO item;
    END IF;
  END IF;
  IF delta<>0 THEN
    INSERT INTO public.inventory_movements(organization_id,item_id,operation,kind,change,balance,note,created_by)
    VALUES(shop,item.id,op,CASE WHEN action='CREATE' THEN 'OPENING' ELSE action END,delta,item.quantity,note,auth.uid());
  END IF;
  result:=private.inventory_item_json(item,true);
  INSERT INTO public.inventory_operations VALUES(shop,op,auth.uid(),intent,result,now());
  RETURN result;
END;
$$;
CREATE FUNCTION private.inventory_read(shop UUID, query JSONB) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE role_name TEXT:=private.inventory_role(shop); rows JSONB; summary JSONB; more BOOLEAN; cursor JSONB;
  filter TEXT:=lower(btrim(COALESCE(query->>'search',''))); state TEXT:=COALESCE(query->>'state','active');
BEGIN
  IF role_name IS NULL THEN RAISE EXCEPTION 'Active shop access required'; END IF;
  IF length(filter)>100 OR state NOT IN ('active','archived') OR jsonb_typeof(query)<>'object' THEN RAISE EXCEPTION 'Invalid inventory filter'; END IF;
  IF query ? 'itemId' THEN
    IF NOT EXISTS(SELECT 1 FROM public.inventory_items WHERE organization_id=shop AND id=(query->>'itemId')::UUID) THEN RAISE EXCEPTION 'Inventory item not found'; END IF;
    SELECT COALESCE(jsonb_agg(entry ORDER BY sequence DESC),'[]'),count(*)>50 INTO rows,more FROM (
      SELECT sequence,jsonb_build_object('sequence',sequence::TEXT,'kind',kind,'change',change::TEXT,'balance',balance::TEXT,'note',note,'at',created_at) entry
      FROM public.inventory_movements WHERE organization_id=shop AND item_id=(query->>'itemId')::UUID
      AND (query->>'before' IS NULL OR sequence<(query->>'before')::BIGINT) ORDER BY sequence DESC LIMIT 51
    ) bounded;
    IF more THEN rows:=rows-50; END IF;
    RETURN jsonb_build_object('rows',rows,'hasMore',more);
  END IF;
  WITH bounded AS (
    SELECT i AS item FROM public.inventory_items i WHERE organization_id=shop AND active=(state='active')
      AND (filter='' OR strpos(lower(name||' '||sku),filter)>0)
      AND (COALESCE((query->>'low')::BOOLEAN,false)=false OR quantity<=minimum)
      AND (query->'after' IS NULL OR (lower(name),id)>(query->'after'->>'name',(query->'after'->>'id')::UUID))
    ORDER BY lower(name),id LIMIT 101
  ) SELECT COALESCE(jsonb_agg(private.inventory_item_json(item,role_name IN ('OWNER','MANAGER')) ORDER BY lower((item).name),(item).id) FILTER(WHERE position<=100),'[]'),count(*)>100
    INTO rows,more FROM (SELECT item,row_number() OVER(ORDER BY lower((item).name),(item).id) position FROM bounded) b;
  SELECT jsonb_build_object('items',count(*)::TEXT,'low',count(*) FILTER(WHERE quantity<=minimum)::TEXT,
    'valueMinor',CASE WHEN role_name IN ('OWNER','MANAGER') THEN round(COALESCE(sum(quantity*cost_minor),0))::NUMERIC(30,0)::TEXT ELSE NULL END)
    INTO summary FROM public.inventory_items WHERE organization_id=shop AND active;
  IF more THEN cursor:=jsonb_build_object('name',lower(rows->99->>'name'),'id',rows->99->>'id'); END IF;
  RETURN jsonb_build_object('rows',rows,'hasMore',more,'cursor',cursor,'summary',summary,'asOf',now());
END;
$$;
CREATE FUNCTION public.inventory_write(p_org UUID,p_operation UUID,p_action TEXT,p_data JSONB) RETURNS JSONB
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.inventory_write(p_org,p_operation,p_action,p_data); $$;
CREATE FUNCTION public.inventory_read(p_org UUID,p_query JSONB DEFAULT '{}') RETURNS JSONB
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT private.inventory_read(p_org,p_query); $$;
REVOKE ALL ON FUNCTION private.inventory_role(UUID),private.inventory_item_json(public.inventory_items,BOOLEAN),private.inventory_number(TEXT,BOOLEAN),
  private.inventory_write(UUID,UUID,TEXT,JSONB),private.inventory_read(UUID,JSONB),public.inventory_write(UUID,UUID,TEXT,JSONB),public.inventory_read(UUID,JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.inventory_write(UUID,UUID,TEXT,JSONB),private.inventory_read(UUID,JSONB),public.inventory_write(UUID,UUID,TEXT,JSONB),public.inventory_read(UUID,JSONB) TO authenticated;
