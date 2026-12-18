-- Both party roles share one chronological statement with independent running balances.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

CREATE FUNCTION private.people_statement(p_query jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE shop uuid:=private.selected_cashbook_shop(); selected_person uuid; start_after text; expected_revision text; result jsonb;
BEGIN
  IF shop IS NULL OR private.party_role(shop) IS NULL THEN
    RAISE EXCEPTION 'Active verified owner or manager access required' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(p_query) IS DISTINCT FROM 'object' OR p_query->>'personId' IS NULL THEN
    RAISE EXCEPTION 'Choose a person' USING ERRCODE='22023';
  END IF;
  selected_person:=(p_query->>'personId')::uuid;
  start_after:=nullif(p_query->>'after','');
  expected_revision:=nullif(p_query->>'revision','');
  IF length(start_after)>300 OR length(expected_revision)>100 OR (start_after IS NOT NULL AND expected_revision IS NULL) THEN
    RAISE EXCEPTION 'Reload the first statement page' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM private.shop_people p WHERE p.organization_id=shop AND p.id=selected_person) THEN
    RAISE EXCEPTION 'Person not found';
  END IF;

  WITH history AS (
    SELECT j.id,j.business_date,j.source_id,j.source,j.description,j.recorded_at,j.event_order,j.document_order,
      CASE c.kind WHEN 'customer' THEN 'receivable' ELSE 'payable' END AS side,
      CASE WHEN c.kind='customer' AND j.debit_code IN ('RECEIVABLES','CUSTOMER_ADVANCES') THEN j.amount_minor ELSE 0 END -
        CASE WHEN c.kind='customer' AND j.credit_code IN ('RECEIVABLES','CUSTOMER_ADVANCES') THEN j.amount_minor ELSE 0 END AS receivable,
      CASE WHEN c.kind='vendor' AND j.credit_code IN ('PAYABLES','SUPPLIER_ADVANCES') THEN j.amount_minor ELSE 0 END -
        CASE WHEN c.kind='vendor' AND j.debit_code IN ('PAYABLES','SUPPLIER_ADVANCES') THEN j.amount_minor ELSE 0 END AS payable
    FROM private.shop_accounting_journal j
    JOIN public.inventory_parties c ON c.organization_id=j.organization_id AND c.id=j.party_id
    WHERE j.organization_id=shop AND c.person_id=selected_person AND j.business_date<=private.inventory_today(shop)
      AND (CASE c.kind
        WHEN 'customer' THEN j.debit_code IN ('RECEIVABLES','CUSTOMER_ADVANCES') OR j.credit_code IN ('RECEIVABLES','CUSTOMER_ADVANCES')
        ELSE j.debit_code IN ('PAYABLES','SUPPLIER_ADVANCES') OR j.credit_code IN ('PAYABLES','SUPPLIER_ADVANCES') END)
  ), running AS MATERIALIZED (
    SELECT h.*,row_number() OVER chronological AS position,
      sum(receivable) OVER chronological AS receivable_balance,sum(payable) OVER chronological AS payable_balance
    FROM history h WINDOW chronological AS (
      ORDER BY business_date,recorded_at,event_order,document_order,id ROWS UNBOUNDED PRECEDING
    )
  ), snapshot AS (
    SELECT private.cashbook_revision()||':'||md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' ORDER BY position),'')) AS revision,
      max(position) FILTER(WHERE id=start_after) AS cursor_position
    FROM running r
  ), page AS (
    SELECT r.*,row_number() OVER(ORDER BY position DESC) AS page_position
    FROM running r CROSS JOIN snapshot s
    WHERE start_after IS NULL OR r.position<s.cursor_position
    ORDER BY position DESC LIMIT 51
  ), payload AS (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id',id,'date',business_date,'sourceId',source_id,'source',source,'description',description,'side',side,
      'changeMinor',(receivable+payable)::text,'receivableMinor',receivable_balance::text,'payableMinor',payable_balance::text
    ) ORDER BY position DESC) FILTER(WHERE page_position<=50),'[]') AS rows,
      count(*)>50 AS more,max(id) FILTER(WHERE page_position=50) AS cursor FROM page
  )
  SELECT jsonb_build_object('organizationId',shop,'personId',selected_person,'revision',s.revision,'rows',p.rows,
    'hasMore',p.more,'cursor',CASE WHEN p.more THEN p.cursor END,'cursorValid',start_after IS NULL OR s.cursor_position IS NOT NULL)
  INTO result FROM snapshot s CROSS JOIN payload p;
  IF (expected_revision IS NOT NULL AND expected_revision<>result->>'revision') OR NOT (result->>'cursorValid')::boolean THEN
    RAISE EXCEPTION 'Statement changed. Reload before continuing' USING ERRCODE='PT409';
  END IF;
  RETURN result-'cursorValid';
END;
$$;

CREATE FUNCTION public.people_statement(p_query jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT private.people_statement(p_query) $$;
REVOKE ALL ON FUNCTION private.people_statement(jsonb),public.people_statement(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.people_statement(jsonb),public.people_statement(jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
