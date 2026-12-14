BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- All economic events are read under the caller's RLS. No historical rows are rewritten.
-- Recorded weighted-average movement values include service materials exactly once.
CREATE VIEW public.shop_profit_events WITH(security_invoker=true) AS
 SELECT t.organization_id,t.id,t.business_date,t.type::text AS type,t.category_id,
 coalesce(c.name,'Uncategorized')::text AS category_name,
 CASE WHEN t.type::text='income' THEN t.amount_paisa ELSE 0 END::bigint AS revenue_paisa,
 0::bigint AS cogs_paisa,0::bigint AS material_cost_paisa,0::bigint AS wastage_paisa,
 CASE WHEN t.type::text='expense' AND lower(coalesce(c.name,'')) NOT IN ('paper stock purchase','stamp paper purchase','stock purchase','stock purchases','purchases','stock') THEN t.amount_paisa ELSE 0 END::bigint AS business_expense_paisa,
 CASE WHEN t.type::text NOT IN ('income','expense') THEN t.amount_paisa ELSE 0 END::bigint AS other_paisa,
 t.adjustment_dir::text AS adjustment_dir,coalesce(t.entry_origin,'sale')::text AS revenue_class,(t.type::text='income' AND t.entry_origin IS NULL) AS legacy_cost_unknown
 FROM public.transactions t LEFT JOIN public.categories c ON c.organization_id=t.organization_id AND c.id=t.category_id WHERE t.status='active'
 UNION ALL
 SELECT d.organization_id,d.id,d.business_date,CASE WHEN d.kind='sale' THEN 'income' ELSE 'expense' END,NULL::uuid,
 CASE WHEN d.kind='sale' THEN 'Sales' ELSE 'Stock loss' END,
 CASE WHEN d.kind='sale' THEN d.total_paisa-coalesce(t.ticket_paisa,0) ELSE 0 END,
 coalesce(cost.product,0)::bigint,coalesce(cost.material,0)::bigint,
 CASE WHEN d.kind='count' THEN greatest(0,-coalesce(cost.stock_value,0)) ELSE 0 END::bigint,0::bigint,0::bigint,NULL::text,'sale'::text,false
 FROM public.inventory_documents d
 LEFT JOIN public.ticket_bookings t ON t.organization_id=d.organization_id AND t.id=d.id
 LEFT JOIN LATERAL (
   SELECT sum(-m.value_change_paisa) FILTER(WHERE d.kind='sale' AND i.kind='stock') AS product,
          sum(-m.value_change_paisa) FILTER(WHERE d.kind='sale' AND i.kind='service') AS material,
          sum(m.value_change_paisa) AS stock_value
   FROM public.inventory_lines l JOIN public.inventory_items i ON i.organization_id=l.organization_id AND i.id=l.item_id
   JOIN public.inventory_movements m ON m.organization_id=l.organization_id AND m.line_id=l.id
   WHERE l.organization_id=d.organization_id AND l.document_id=d.id AND m.reverses_movement_id IS NULL
 ) cost ON true
 WHERE d.kind IN ('sale','count') AND NOT EXISTS(SELECT 1 FROM public.inventory_document_reversals r WHERE r.organization_id=d.organization_id AND r.document_id=d.id)
 UNION ALL
 SELECT d.organization_id,d.id,d.business_date,CASE WHEN d.kind='SALE' THEN 'income' ELSE 'expense' END,NULL::uuid,
 CASE WHEN d.kind='SALE' THEN 'Legacy credit sale' ELSE 'Bills' END,
 CASE WHEN d.kind='SALE' THEN d.amount_minor ELSE 0 END,0::bigint,0::bigint,0::bigint,
 CASE WHEN d.kind='BILL' THEN d.amount_minor ELSE 0 END,0::bigint,NULL::text,'sale'::text,(d.kind='SALE')
 FROM public.party_documents d WHERE d.kind IN ('SALE','BILL') AND d.voided_at IS NULL
 AND NOT EXISTS(SELECT 1 FROM public.ticket_bookings t WHERE t.organization_id=d.organization_id AND t.supplier_bill_id=d.id);
REVOKE ALL ON public.shop_profit_events FROM PUBLIC,anon,authenticated;
-- Raw party records remain private; only the scoped dispatcher can read the event view.

CREATE FUNCTION private.shop_period_events(target_shop uuid,start_date date,end_date date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR private.party_role(target_shop) IS NULL THEN RAISE EXCEPTION 'Active shop membership required'; END IF;
 IF start_date IS NULL OR end_date IS NULL OR start_date>end_date THEN RAISE EXCEPTION 'Choose a valid date range'; END IF;
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY business_date,id) FROM public.shop_profit_events e WHERE organization_id=target_shop AND business_date BETWEEN start_date AND end_date),'[]');
END $$;
CREATE FUNCTION public.shop_period_events(target_shop uuid,start_date date,end_date date) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT private.shop_period_events(target_shop,start_date,end_date); $$;
REVOKE ALL ON FUNCTION private.shop_period_events(uuid,date,date),public.shop_period_events(uuid,date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.shop_period_events(uuid,date,date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.shop_period_events(uuid,date,date) TO authenticated;
CREATE VIEW public.shop_history WITH(security_invoker=true) AS
 SELECT t.organization_id,t.id,'cash'::text AS source,t.business_date,t.type::text AS kind,t.raw_text AS label,
 t.amount_paisa,t.status::text AS status,NULL::uuid AS party_id
 FROM public.transactions t
 UNION ALL
 SELECT d.organization_id,d.id,'inventory',d.business_date,d.kind,coalesce(d.reference,'#'||d.document_number),d.total_paisa,
 CASE WHEN r.id IS NULL THEN 'active' ELSE 'voided' END,d.party_id
 FROM public.inventory_documents d LEFT JOIN public.inventory_document_reversals r ON r.organization_id=d.organization_id AND r.document_id=d.id
 UNION ALL
 SELECT d.organization_id,d.id,'bill',d.business_date,CASE d.kind WHEN 'BILL' THEN 'expense' WHEN 'SALE' THEN 'sale' ELSE 'opening' END,
 coalesce(nullif(d.reference,''),'Bill'),d.amount_minor,CASE WHEN d.voided_at IS NULL THEN 'active' ELSE 'voided' END,d.party_id
 FROM public.party_documents d WHERE NOT EXISTS(SELECT 1 FROM public.ticket_bookings t WHERE t.organization_id=d.organization_id AND t.supplier_bill_id=d.id)
 UNION ALL
 SELECT p.organization_id,p.id,'party_payment',p.business_date,'payment',coalesce(nullif(p.reference,''),'Party payment'),p.amount_minor,
 CASE WHEN p.voided_at IS NULL THEN 'active' ELSE 'voided' END,p.party_id
 FROM public.party_payments p WHERE NOT p.opening AND NOT EXISTS(SELECT 1 FROM public.party_documents d WHERE d.organization_id=p.organization_id AND d.id=p.id)
 UNION ALL
 SELECT p.organization_id,p.id,'inventory_payment',p.business_date,'payment','Document payment',p.amount_paisa,
 CASE WHEN p.reverses_payment_id IS NULL THEN 'active' ELSE 'voided' END,d.party_id
 FROM public.inventory_payments p JOIN public.inventory_documents d ON d.organization_id=p.organization_id AND d.id=p.document_id
 WHERE p.id<>p.document_id;
REVOKE ALL ON public.shop_history FROM PUBLIC,anon,authenticated;
CREATE FUNCTION private.shop_history_read(target_shop uuid,search_text text DEFAULT '',filter_kind text DEFAULT 'all',from_date date DEFAULT NULL,to_date date DEFAULT NULL,page_number integer DEFAULT 0)
RETURNS SETOF public.shop_history LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR private.party_role(target_shop) IS NULL THEN RAISE EXCEPTION 'Active owner or manager required'; END IF;
 IF page_number<0 OR page_number>100000 OR length(search_text)>150 THEN RAISE EXCEPTION 'Invalid history filter'; END IF;
 RETURN QUERY SELECT * FROM public.shop_history h WHERE h.organization_id=target_shop
 AND (filter_kind='all' OR h.kind=filter_kind) AND strpos(lower(h.label),lower(search_text))>0
 AND (from_date IS NULL OR h.business_date>=from_date) AND (to_date IS NULL OR h.business_date<=to_date)
 ORDER BY h.business_date DESC,h.source,h.id LIMIT 26 OFFSET page_number*25;
END $$;
CREATE FUNCTION public.shop_history_read(target_shop uuid,search_text text DEFAULT '',filter_kind text DEFAULT 'all',from_date date DEFAULT NULL,to_date date DEFAULT NULL,page_number integer DEFAULT 0)
RETURNS SETOF public.shop_history LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT * FROM private.shop_history_read(target_shop,search_text,filter_kind,from_date,to_date,page_number); $$;
REVOKE ALL ON FUNCTION private.shop_history_read(uuid,text,text,date,date,integer),public.shop_history_read(uuid,text,text,date,date,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.shop_history_read(uuid,text,text,date,date,integer),public.shop_history_read(uuid,text,text,date,date,integer) TO authenticated;

-- Ticket cancellation also cancels its supplier payable. Applied supplier payments must be reversed first.
CREATE FUNCTION private.reverse_shop_document(target_shop uuid,reversal_key uuid,target_document uuid,reason text,expected_payment_revision integer) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ticket public.ticket_bookings;
BEGIN
 PERFORM private.lock_inventory(target_shop);
 SELECT * INTO ticket FROM public.ticket_bookings WHERE organization_id=target_shop AND id=target_document;
 IF FOUND AND NOT EXISTS(SELECT 1 FROM public.inventory_document_reversals WHERE organization_id=target_shop AND id=reversal_key) THEN
   IF EXISTS(SELECT 1 FROM public.party_allocations a JOIN public.party_payments p ON p.organization_id=a.organization_id AND p.id=a.payment_id WHERE a.organization_id=target_shop AND a.document_id=ticket.supplier_bill_id AND a.voided_at IS NULL AND p.voided_at IS NULL) THEN
     RAISE EXCEPTION 'Reverse the ticket supplier payments before cancelling this booking';
   END IF;
   UPDATE public.party_documents SET voided_at=now(),void_reason=reason,voided_by=auth.uid() WHERE organization_id=target_shop AND id=ticket.supplier_bill_id AND voided_at IS NULL;
 END IF;
 RETURN private.reverse_inventory_document(target_shop,reversal_key,target_document,reason,expected_payment_revision);
END $$;
CREATE FUNCTION public.reverse_shop_document(target_shop uuid,reversal_key uuid,target_document uuid,reason text,expected_payment_revision integer) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.reverse_shop_document(target_shop,reversal_key,target_document,reason,expected_payment_revision); $$;
REVOKE ALL ON FUNCTION private.reverse_shop_document(uuid,uuid,uuid,text,integer),public.reverse_shop_document(uuid,uuid,uuid,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.reverse_shop_document(uuid,uuid,uuid,text,integer),public.reverse_shop_document(uuid,uuid,uuid,text,integer) TO authenticated;
-- New shops receive general categories. Existing category IDs, labels and history are untouched.
CREATE OR REPLACE FUNCTION public.seed_shop_defaults(target_org_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO public.categories(organization_id,name,kind,unusual_amount_limit_paisa,is_default,display_order) VALUES
 (target_org_id,'Other income','income',5000000,true,1),
 (target_org_id,'Rent','expense',5000000,true,2),(target_org_id,'Utilities','expense',5000000,false,3),
 (target_org_id,'Transport','expense',5000000,false,4),(target_org_id,'Repairs','expense',5000000,false,5),
 (target_org_id,'Supplies','expense',5000000,false,6),(target_org_id,'Other expense','expense',5000000,false,7)
 ON CONFLICT(organization_id,name) DO NOTHING;
 INSERT INTO public.payment_accounts(organization_id,name,type,current_balance,opening_balance,is_default,is_active)
 SELECT target_org_id,'Cash','CASH',0,0,true,true WHERE NOT EXISTS(SELECT 1 FROM public.payment_accounts WHERE organization_id=target_org_id AND is_default AND is_active);
END $$;
REVOKE ALL ON FUNCTION public.seed_shop_defaults(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.add_print_shop_template(target_shop uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE paper uuid:=md5(target_shop::text||':template:paper')::uuid;
BEGIN
 PERFORM private.lock_inventory(target_shop);
 IF NOT EXISTS(SELECT 1 FROM public.inventory_items WHERE organization_id=target_shop AND name='Paper (sheets)') THEN
   PERFORM private.save_inventory_item(target_shop,paper,'stock','Paper (sheets)','sheet','[]');
 END IF;
 SELECT id INTO paper FROM public.inventory_items WHERE organization_id=target_shop AND name='Paper (sheets)' AND unit='sheet';
 IF paper IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.inventory_items WHERE organization_id=target_shop AND name='Copy service') THEN
   PERFORM private.save_inventory_item(target_shop,md5(target_shop::text||':template:copy')::uuid,'service','Copy service','copy',jsonb_build_array(jsonb_build_object('item_id',paper,'quantity','1')));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.inventory_items WHERE organization_id=target_shop AND name='Notebook') THEN
   PERFORM private.save_inventory_item(target_shop,md5(target_shop::text||':template:notebook')::uuid,'stock','Notebook','piece','[]');
 END IF;
 INSERT INTO public.categories(organization_id,name,kind,unusual_amount_limit_paisa,is_default,display_order) VALUES
 (target_shop,'Printing supplies','expense',5000000,false,20),(target_shop,'Machine maintenance','expense',5000000,false,21)
 ON CONFLICT(organization_id,name) DO NOTHING;
END $$;
CREATE FUNCTION public.add_print_shop_template(target_shop uuid) RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.add_print_shop_template(target_shop); $$;
REVOKE ALL ON FUNCTION private.add_print_shop_template(uuid),public.add_print_shop_template(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.add_print_shop_template(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_print_shop_template(uuid) TO authenticated;
CREATE VIEW public.shop_item_catalog WITH(security_invoker=true) AS
 SELECT i.*,cost.unit_price_paisa AS last_purchase_paisa FROM public.inventory_items i LEFT JOIN LATERAL (
 SELECT l.unit_price_paisa FROM public.inventory_lines l JOIN public.inventory_documents d ON d.organization_id=l.organization_id AND d.id=l.document_id
 WHERE l.organization_id=i.organization_id AND l.item_id=i.id AND d.kind='purchase'
 AND NOT EXISTS(SELECT 1 FROM public.inventory_document_reversals r WHERE r.organization_id=d.organization_id AND r.document_id=d.id)
 ORDER BY d.business_date DESC,d.document_number DESC LIMIT 1) cost ON true;
REVOKE ALL ON public.shop_item_catalog FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.shop_item_catalog TO authenticated;
CREATE FUNCTION private.shop_record_export(target_shop uuid,table_name text,page_number integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR private.party_role(target_shop) IS NULL THEN RAISE EXCEPTION 'Active owner or manager required'; END IF;
 IF table_name NOT IN ('inventory_items','inventory_components','inventory_documents','inventory_lines','inventory_movements','inventory_payments','inventory_document_reversals','party_documents','party_payments','party_allocations','ticket_bookings','inventory_corrections','inventory_parties') OR page_number<0 THEN RAISE EXCEPTION 'Invalid export request'; END IF;
 EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t)),''[]''::jsonb) FROM (SELECT * FROM public.%I WHERE organization_id=$1 ORDER BY id LIMIT 500 OFFSET $2) t',table_name) INTO result USING target_shop,page_number*500;
 RETURN result;
END $$;
CREATE FUNCTION public.shop_record_export(target_shop uuid,table_name text,page_number integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT private.shop_record_export(target_shop,table_name,page_number); $$;
REVOKE ALL ON FUNCTION private.shop_record_export(uuid,text,integer),public.shop_record_export(uuid,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.shop_record_export(uuid,text,integer),public.shop_record_export(uuid,text,integer) TO authenticated;
CREATE FUNCTION private.shop_best_seller(target_shop uuid,start_date date,end_date date) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result text;
BEGIN
 IF auth.uid() IS NULL OR private.party_role(target_shop) IS NULL THEN RAISE EXCEPTION 'Active owner or manager required'; END IF;
 SELECT l.item_name INTO result FROM public.inventory_lines l
 JOIN public.inventory_documents d ON d.organization_id=l.organization_id AND d.id=l.document_id
 LEFT JOIN public.ticket_bookings t ON t.organization_id=d.organization_id AND t.id=d.id
 WHERE d.organization_id=target_shop AND d.kind='sale' AND d.business_date BETWEEN start_date AND end_date
 AND NOT EXISTS(SELECT 1 FROM public.inventory_document_reversals r WHERE r.organization_id=d.organization_id AND r.document_id=d.id)
 GROUP BY l.item_id,l.item_name ORDER BY sum(l.total_paisa-coalesce(t.ticket_paisa,0)) DESC,l.item_name LIMIT 1;
 RETURN result;
END $$;
CREATE FUNCTION public.shop_best_seller(target_shop uuid,start_date date,end_date date) RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT private.shop_best_seller(target_shop,start_date,end_date); $$;
REVOKE ALL ON FUNCTION private.shop_best_seller(uuid,date,date),public.shop_best_seller(uuid,date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.shop_best_seller(uuid,date,date),public.shop_best_seller(uuid,date,date) TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
