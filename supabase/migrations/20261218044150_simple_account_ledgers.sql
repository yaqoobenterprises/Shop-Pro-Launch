-- Source-backed double-entry account ledgers. No new financial storage, backfill or write path.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE VIEW private.simple_account_catalog AS
SELECT a.organization_id, a.account_number, a.code AS account_key,
  CASE a.code WHEN 'RECEIVABLES' THEN 'Accounts receivable'
    WHEN 'PAYABLES' THEN 'Accounts payable'
    WHEN 'SUPPLIER_ADVANCES' THEN 'Advances paid'
    WHEN 'CUSTOMER_ADVANCES' THEN 'Advances received'
    WHEN 'SUPPLIER_COSTS' THEN 'Credit expenses'
    WHEN 'SALES' THEN 'Credit sales'
    WHEN 'CASHBOOK_INCOME' THEN 'Cash income'
    WHEN 'CASHBOOK_EXPENSE' THEN 'Cash operating expenses'
    ELSE a.name END AS name,
  a.kind, CASE WHEN a.code LIKE 'money:%' THEN '1010' END AS parent_number,
  CASE WHEN a.code LIKE 'money:%' THEN 'money' ELSE 'control' END AS scope,
  coalesce(m.is_active,true) AS active, m.id AS source_id
FROM private.shop_chart_of_accounts a
LEFT JOIN public.payment_accounts m ON m.organization_id=a.organization_id AND a.code='money:'||m.id::text
UNION ALL
SELECT o.id,'1010','MONEY_CONTROL','Cash & bank','Asset',NULL,'money_control',true,NULL::uuid
FROM public.organizations o
UNION ALL
SELECT c.organization_id,n.account_number,'party:'||c.id::text,c.name,
  CASE c.kind WHEN 'customer' THEN 'Asset' ELSE 'Liability' END,
  n.family,CASE c.kind WHEN 'customer' THEN 'receivable' ELSE 'payable' END,c.active,c.id
FROM public.inventory_parties c
JOIN private.shop_subaccount_codes n ON n.organization_id=c.organization_id
  AND n.family=CASE c.kind WHEN 'customer' THEN '1100' ELSE '2100' END AND n.source_id=c.id;

REVOKE ALL ON private.simple_account_catalog FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.simple_account_ledger(p_query jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE shop uuid:=private.selected_cashbook_shop(); a private.simple_account_catalog;
  mode text; term text; first_day date; last_day date; today date;
  start_after text; expected_revision text; current_revision text; result jsonb;
BEGIN
  IF shop IS NULL OR private.party_role(shop) IS NULL THEN
    RAISE EXCEPTION 'Active verified owner or manager access required' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(p_query) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid ledger query' USING ERRCODE='22023'; END IF;
  mode:=coalesce(p_query->>'mode','catalog');
  IF mode='catalog' THEN
    term:=lower(btrim(coalesce(p_query->>'search','')));
    IF length(term)>100 THEN RAISE EXCEPTION 'Search is too long' USING ERRCODE='22023'; END IF;
    WITH page AS (
      SELECT c.*,row_number() OVER(ORDER BY account_number) AS position
      FROM private.simple_account_catalog c
      WHERE c.organization_id=shop AND (term='' OR strpos(lower(c.name),term)>0 OR strpos(c.account_number,term)>0 OR c.source_id::text=term)
        -- Retain every legacy account with ledger history, without adding unused inventory modules.
        AND (c.account_key NOT IN ('INVENTORY','COST_OF_SALES','STOCK_USED','INVENTORY_ADJUSTMENTS','TRANSFER_CLEARING','REVIEW')
          OR EXISTS(SELECT 1 FROM private.shop_accounting_lines l WHERE l.organization_id=shop AND l.account_code=c.account_key))
      ORDER BY account_number LIMIT 501
    )
    SELECT jsonb_build_object('organizationId',shop,'hasMore',count(*)>500,
      'accounts',coalesce(jsonb_agg(jsonb_build_object('accountNumber',account_number,'name',name,'kind',kind,
        'scope',scope,'parentNumber',parent_number,'active',active,'sourceId',source_id) ORDER BY position)
        FILTER(WHERE position<=500),'[]')) INTO result FROM page;
    RETURN result;
  END IF;
  IF mode<>'ledger' THEN RAISE EXCEPTION 'Invalid ledger mode' USING ERRCODE='22023'; END IF;
  SELECT * INTO a FROM private.simple_account_catalog c
    WHERE c.organization_id=shop AND c.account_number=p_query->>'accountNumber';
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an account code in this shop' USING ERRCODE='22023'; END IF;
  today:=private.inventory_today(shop);
  IF (nullif(p_query->>'from','') IS NOT NULL AND p_query->>'from' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    OR (nullif(p_query->>'to','') IS NOT NULL AND p_query->>'to' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') THEN
    RAISE EXCEPTION 'Choose valid ledger dates' USING ERRCODE='22023';
  END IF;
  first_day:=coalesce(nullif(p_query->>'from','')::date,'0001-01-01'::date);
  last_day:=coalesce(nullif(p_query->>'to','')::date,today);
  IF first_day>last_day OR last_day>today THEN RAISE EXCEPTION 'Choose a valid ledger period' USING ERRCODE='22023'; END IF;
  start_after:=nullif(p_query->>'after','');
  expected_revision:=nullif(p_query->>'revision','');
  IF length(start_after)>300 OR length(expected_revision)>100 OR (start_after IS NOT NULL AND expected_revision IS NULL) THEN
    RAISE EXCEPTION 'Reload the first ledger page' USING ERRCODE='22023';
  END IF;
  -- A party ledger includes both its due and advance controls. Allocation between them has
  -- equal debit and credit and zero net movement, so omit those internal allocations from the individual ledger.
  -- Cash control includes both transfer legs to show all bank/cash activity.
  WITH classified AS MATERIALIZED (
    SELECT j.*,
      CASE a.scope WHEN 'money_control' THEN j.debit_code LIKE 'money:%'
        WHEN 'receivable' THEN j.party_id=a.source_id AND j.debit_code IN ('RECEIVABLES','CUSTOMER_ADVANCES')
        WHEN 'payable' THEN j.party_id=a.source_id AND j.debit_code IN ('PAYABLES','SUPPLIER_ADVANCES')
        ELSE j.debit_code=a.account_key END AS debit_matches,
      CASE a.scope WHEN 'money_control' THEN j.credit_code LIKE 'money:%'
        WHEN 'receivable' THEN j.party_id=a.source_id AND j.credit_code IN ('RECEIVABLES','CUSTOMER_ADVANCES')
        WHEN 'payable' THEN j.party_id=a.source_id AND j.credit_code IN ('PAYABLES','SUPPLIER_ADVANCES')
        ELSE j.credit_code=a.account_key END AS credit_matches
    FROM private.shop_accounting_journal j WHERE j.organization_id=shop AND j.business_date<=last_day
  ), movement AS MATERIALIZED (
    SELECT c.*,
      CASE WHEN debit_matches THEN amount_minor ELSE 0 END AS debit,
      CASE WHEN credit_matches THEN amount_minor ELSE 0 END AS credit,
      d.account_number AS debit_number,d.name AS debit_name,
      k.account_number AS credit_number,k.name AS credit_name,
      party.name AS party_name,party_code.account_number AS party_number
    FROM classified c
    LEFT JOIN private.simple_account_catalog d ON d.organization_id=shop AND d.account_key=c.debit_code
    LEFT JOIN private.simple_account_catalog k ON k.organization_id=shop AND k.account_key=c.credit_code
    LEFT JOIN public.inventory_parties party ON party.organization_id=shop AND party.id=c.party_id
    LEFT JOIN private.shop_subaccount_codes party_code ON party_code.organization_id=shop AND party_code.source_id=c.party_id
      AND party_code.family=CASE party.kind WHEN 'customer' THEN '1100' ELSE '2100' END
    WHERE (debit_matches OR credit_matches)
      AND (a.scope NOT IN ('receivable','payable') OR NOT (debit_matches AND credit_matches))
  ), running AS MATERIALIZED (
    SELECT m.*,row_number() OVER chronological AS position,
      sum(debit-credit) OVER chronological AS balance
    FROM movement m WINDOW chronological AS
      (ORDER BY business_date,recorded_at,event_order,document_order,id ROWS UNBOUNDED PRECEDING)
  ), summary AS (
    SELECT coalesce(sum(debit-credit) FILTER(WHERE business_date<first_day),0) AS opening,
      coalesce(sum(debit) FILTER(WHERE business_date>=first_day),0) AS debits,
      coalesce(sum(credit) FILTER(WHERE business_date>=first_day),0) AS credits,
      count(*) FILTER(WHERE business_date>=first_day) AS entry_count,
      count(*) FILTER(WHERE debit_number IS NULL OR credit_number IS NULL OR amount_minor<=0 OR debit_code=credit_code) AS invalid_rows,
      -- A digest also detects changes in retired source paths not covered by the cashbook revision.
      md5(coalesce(string_agg(md5(jsonb_build_array(id,business_date,recorded_at,event_order,document_order,
        debit,credit,debit_number,debit_name,credit_number,credit_name,description,party_name,party_number)::text),'' ORDER BY position),'')) AS fingerprint,
      max(position) FILTER(WHERE id=start_after AND business_date>=first_day) AS cursor_position
    FROM running
  ), page AS (
    SELECT r.*,row_number() OVER(ORDER BY position) AS page_position
    FROM running r CROSS JOIN summary s WHERE r.business_date>=first_day
      AND (start_after IS NULL OR r.position>s.cursor_position)
    ORDER BY position LIMIT 101
  ), data AS (
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'date',business_date,'description',description,'source',source,
      'sourceId',source_id,'party',party_name,'partyNumber',party_number,'debitNumber',debit_number,'debitName',debit_name,
      'creditNumber',credit_number,'creditName',credit_name,'debitMinor',debit::text,
      'creditMinor',credit::text,'balanceMinor',balance::text) ORDER BY position) FILTER(WHERE page_position<=100),'[]') AS rows,
      count(*)>100 AS more, max(id) FILTER(WHERE page_position=100) AS cursor
    FROM page
  )
  SELECT jsonb_build_object('organizationId',shop,'account',jsonb_build_object('accountNumber',a.account_number,'name',a.name,
    'kind',a.kind,'scope',a.scope,'parentNumber',a.parent_number,'active',a.active,'sourceId',a.source_id),
    'from',first_day,'to',last_day,'openingMinor',s.opening::text,'debitMinor',s.debits::text,'creditMinor',s.credits::text,
    'closingMinor',(s.opening+s.debits-s.credits)::text,'count',s.entry_count,'rows',d.rows,'hasMore',d.more,
    'cursor',CASE WHEN d.more THEN d.cursor END,
    'revision',private.cashbook_revision()||':'||s.fingerprint,
    'invalidRows',s.invalid_rows,'cursorValid',start_after IS NULL OR s.cursor_position IS NOT NULL) INTO result
  FROM summary s CROSS JOIN data d;
  current_revision:=result->>'revision';
  IF (result->>'invalidRows')::bigint<>0 THEN RAISE EXCEPTION 'Ledger contains unmapped or invalid postings' USING ERRCODE='22000'; END IF;
  IF expected_revision IS NOT NULL AND expected_revision<>current_revision OR NOT (result->>'cursorValid')::boolean THEN
    RAISE EXCEPTION 'Ledger changed. Generate it again before loading more' USING ERRCODE='PT409';
  END IF;
  RETURN result-'cursorValid'-'invalidRows';
END $$;

CREATE FUNCTION public.simple_account_ledger(p_query jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT private.simple_account_ledger(p_query)
$$;
REVOKE ALL ON FUNCTION private.simple_account_ledger(jsonb),public.simple_account_ledger(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.simple_account_ledger(jsonb),public.simple_account_ledger(jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
