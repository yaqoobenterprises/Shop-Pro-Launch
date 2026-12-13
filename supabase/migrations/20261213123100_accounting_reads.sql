BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE VIEW private.shop_chart_of_accounts AS
SELECT a.organization_id,'money:'||a.id::text AS code,a.name,'Asset'::text AS kind,ids.account_number
FROM public.payment_accounts a
JOIN private.shop_subaccount_codes ids ON ids.organization_id=a.organization_id AND ids.family='1010' AND ids.source_id=a.id
UNION ALL
SELECT o.id,c.code,c.name,c.kind,c.account_number FROM public.organizations o CROSS JOIN (VALUES
  ('RECEIVABLES','Trade receivables','Asset','1100'),
  ('SUPPLIER_ADVANCES','Supplier advances','Asset','1150'),
  ('INVENTORY','Inventory','Asset','1200'),
  ('TRANSFER_CLEARING','Transfers in transit','Asset','1090'),
  ('PAYABLES','Trade payables','Liability','2100'),
  ('CUSTOMER_ADVANCES','Customer advances','Liability','2150'),
  ('CAPITAL','Owner capital','Equity','3000'),
  ('DRAWINGS','Owner drawings','Equity','3100'),
  ('OPENING_EQUITY','Opening balances','Equity','3900'),
  ('REVIEW','Unclassified adjustments','Review','3950'),
  ('SALES','Sales','Income','4000'),
  ('CASHBOOK_INCOME','Other cash income','Income','4100'),
  ('CASHBOOK_EXPENSE','Operating expenses','Expense','6000'),
  ('COST_OF_SALES','Cost of sales','Expense','5000'),
  ('SUPPLIER_COSTS','Supplier bills without stock','Expense','6100'),
  ('STOCK_USED','Stock used by the shop','Expense','6200'),
  ('INVENTORY_ADJUSTMENTS','Stock count gains and losses','Expense','6250')
) c(code,name,kind,account_number);
REVOKE ALL ON private.shop_chart_of_accounts FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.shop_accounting_read(shop uuid, args jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE start_day date; end_day date; selected_account text; mode text; result jsonb; grain text;
BEGIN
  IF private.party_role(shop) IS NULL THEN RAISE EXCEPTION 'Owner or manager access required' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(args) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid ledger filters'; END IF;
  mode:=coalesce(args->>'mode','trial');
  start_day:=(args->>'from')::date;
  end_day:=(args->>'to')::date;
  selected_account:=nullif(args->>'account','');
  IF start_day IS NULL OR end_day IS NULL OR start_day>end_day OR end_day-start_day>36600 
     OR mode NOT IN ('trial','journal','performance') THEN RAISE EXCEPTION 'Choose a valid ledger period'; END IF;
  IF selected_account IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM private.shop_chart_of_accounts a WHERE a.organization_id=shop AND a.code=selected_account
  ) THEN RAISE EXCEPTION 'Choose a valid account'; END IF;

  IF mode='performance' THEN
    grain := CASE WHEN end_day-start_day <= 31 THEN 'day'
      WHEN end_day-start_day <= 366 THEN 'month' ELSE 'year' END;
    WITH posted AS (
      SELECT date_trunc(grain,l.business_date::timestamp)::date AS bucket,
        coalesce(sum(l.credit_minor-l.debit_minor) FILTER(WHERE a.kind='Income'),0) AS income,
        coalesce(sum(l.debit_minor-l.credit_minor) FILTER(WHERE a.kind='Expense'),0) AS expense,
        count(*) AS count
      FROM private.shop_accounting_lines l
      JOIN private.shop_chart_of_accounts a ON a.organization_id=shop AND a.code=l.account_code
      WHERE l.organization_id=shop AND l.business_date BETWEEN start_day AND end_day
        AND a.kind IN ('Income','Expense')
      GROUP BY 1
    ), buckets AS (
      SELECT days::date AS bucket,coalesce(p.income,0) AS income,coalesce(p.expense,0) AS expense,coalesce(p.count,0) AS count
      FROM generate_series(date_trunc(grain,start_day::timestamp),date_trunc(grain,end_day::timestamp),('1 '||grain)::interval) days
      LEFT JOIN posted p ON p.bucket=days::date
    )
    SELECT jsonb_build_object('grain',grain,'incomeMinor',sum(income)::text,'expenseMinor',sum(expense)::text,
      'netMinor',(sum(income)-sum(expense))::text,'buckets',jsonb_agg(
        jsonb_build_object('date',bucket,'incomeMinor',income::text,'expenseMinor',expense::text,'count',count)
        ORDER BY bucket)) INTO result
    FROM buckets;
    RETURN result;
  END IF;

  IF mode='trial' THEN
    WITH balances AS (
      SELECT l.account_code,
        coalesce(sum(l.debit_minor-l.credit_minor) FILTER (WHERE l.business_date<start_day),0) AS opening,
        coalesce(sum(l.debit_minor) FILTER (WHERE l.business_date>=start_day),0) AS debits,
        coalesce(sum(l.credit_minor) FILTER (WHERE l.business_date>=start_day),0) AS credits
      FROM private.shop_accounting_lines l WHERE l.organization_id=shop AND l.business_date<=end_day
      GROUP BY l.account_code
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('code',a.code,'accountNumber',a.account_number,'name',a.name,'kind',a.kind,'openingMinor',coalesce(b.opening,0)::text,
      'debitMinor',coalesce(b.debits,0)::text,'creditMinor',coalesce(b.credits,0)::text,
      'closingMinor',coalesce(b.opening+b.debits-b.credits,0)::text)
      ORDER BY a.account_number),'[]') INTO result
    FROM private.shop_chart_of_accounts a LEFT JOIN balances b ON b.account_code=a.code
    WHERE a.organization_id=shop;
    RETURN jsonb_build_object('accounts',result);
  END IF;

  WITH page AS (
    SELECT j.*,debit.name AS debit_name,credit.name AS credit_name,party.name AS party_name,debit.account_number AS debit_number,credit.account_number AS credit_number,
      row_number() OVER (ORDER BY j.business_date DESC,j.id DESC) AS position
    FROM private.shop_accounting_journal j
    JOIN private.shop_chart_of_accounts debit ON debit.organization_id=shop AND debit.code=j.debit_code
    JOIN private.shop_chart_of_accounts credit ON credit.organization_id=shop AND credit.code=j.credit_code
    LEFT JOIN public.inventory_parties party ON party.organization_id=shop AND party.id=j.party_id
    WHERE j.organization_id=shop AND j.business_date BETWEEN start_day AND end_day
      AND (selected_account IS NULL OR selected_account IN (j.debit_code,j.credit_code))
      AND (args->'after' IS NULL OR (j.business_date,j.id)<((args->'after'->>'date')::date,args->'after'->>'id'))
    ORDER BY j.business_date DESC,j.id DESC LIMIT 101
  )
  SELECT jsonb_build_object('rows',coalesce(jsonb_agg(jsonb_build_object(
    'id',p.id,'date',p.business_date,'sourceId',p.source_id,'source',p.source,'description',p.description,'party',p.party_name,
    'debitCode',p.debit_code,'creditCode',p.credit_code,'debitNumber',p.debit_number,'creditNumber',p.credit_number,'debit',p.debit_name,'credit',p.credit_name,'amountMinor',p.amount_minor::text)
    ORDER BY p.business_date DESC,p.id DESC) FILTER (WHERE position<=100),'[]'),'hasMore',count(*)>100) INTO result
  FROM page p;
  RETURN result;
END;
$$;

CREATE FUNCTION public.shop_accounting_read(p_org uuid, p_query jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.shop_accounting_read(p_org,p_query);
$$;
REVOKE ALL ON FUNCTION private.shop_accounting_read(uuid,jsonb),public.shop_accounting_read(uuid,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.shop_accounting_read(uuid,jsonb),public.shop_accounting_read(uuid,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';

COMMIT;

