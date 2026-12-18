-- Management statements from the same scoped journal as the account ledgers.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

CREATE FUNCTION private.shop_financial_statements(p_query jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE shop uuid:=private.selected_cashbook_shop(); first_day date; last_day date; today date; result jsonb;
BEGIN
  IF shop IS NULL OR private.party_role(shop) IS NULL THEN
    RAISE EXCEPTION 'Active verified owner or manager access required' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(p_query) IS DISTINCT FROM 'object'
    OR coalesce(p_query->>'from','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    OR coalesce(p_query->>'to','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Choose valid statement dates' USING ERRCODE='22023';
  END IF;
  first_day:=(p_query->>'from')::date;
  last_day:=(p_query->>'to')::date;
  today:=private.inventory_today(shop);
  IF first_day>last_day OR last_day>today THEN
    RAISE EXCEPTION 'Choose a valid statement period' USING ERRCODE='22023';
  END IF;

  WITH balances AS (
    SELECT l.account_code,
      coalesce(sum(l.debit_minor-l.credit_minor) FILTER(WHERE l.business_date<first_day),0) AS opening,
      coalesce(sum(l.debit_minor) FILTER(WHERE l.business_date>=first_day),0) AS debits,
      coalesce(sum(l.credit_minor) FILTER(WHERE l.business_date>=first_day),0) AS credits
    FROM private.shop_accounting_lines l
    WHERE l.organization_id=shop AND l.business_date<=last_day GROUP BY l.account_code
  ), chart AS (
    SELECT code,account_number,name,kind FROM private.shop_chart_of_accounts WHERE organization_id=shop
  ), accounts AS (
    SELECT a.account_number,a.name,a.kind,
      coalesce(b.opening,0) AS opening,coalesce(b.debits,0) AS debits,coalesce(b.credits,0) AS credits,
      coalesce(b.opening+b.debits-b.credits,0) AS closing
    FROM chart a FULL JOIN balances b ON a.code=b.account_code
  ), totals AS (
    SELECT coalesce(sum(opening),0) AS opening,coalesce(sum(debits),0) AS debits,
      coalesce(sum(credits),0) AS credits,coalesce(sum(closing),0) AS closing,
      coalesce(sum(credits-debits) FILTER(WHERE kind='Income'),0) AS income,
      coalesce(sum(debits-credits) FILTER(WHERE kind='Expense'),0) AS expense,
      coalesce(sum(closing) FILTER(WHERE kind='Asset'),0) AS assets,
      coalesce(-sum(closing) FILTER(WHERE kind='Liability'),0) AS liabilities,
      coalesce(-sum(closing) FILTER(WHERE kind='Equity'),0) AS equity,
      coalesce(-sum(closing) FILTER(WHERE kind IN ('Income','Expense')),0) AS retained_result,
      coalesce(-sum(closing) FILTER(WHERE kind='Review'),0) AS review,
      count(*) FILTER(WHERE account_number IS NULL) AS unmapped,
      count(DISTINCT account_number)=count(*) AS unique_codes,
      coalesce(jsonb_agg(jsonb_build_object('accountNumber',account_number,'name',name,'kind',kind,
        'openingMinor',opening::text,'debitMinor',debits::text,'creditMinor',credits::text,
        'closingMinor',closing::text) ORDER BY account_number),'[]') AS rows
    FROM accounts
  )
  SELECT jsonb_build_object(
    'organizationId',shop,'from',first_day,'to',last_day,
    'trial',jsonb_build_object('openingMinor',opening::text,'debitMinor',debits::text,'creditMinor',credits::text,'closingMinor',closing::text),
    'income',jsonb_build_object('incomeMinor',income::text,'expenseMinor',expense::text,'netMinor',(income-expense)::text),
    'position',jsonb_build_object('assetMinor',assets::text,'liabilityMinor',liabilities::text,'equityMinor',equity::text,
      'retainedResultMinor',retained_result::text,'reviewMinor',review::text),
    'categoryReviewCount',(SELECT count(*) FROM private.shop_cashbook_category_exceptions e
      JOIN public.transactions t ON t.organization_id=e.organization_id AND t.id=e.transaction_id
      WHERE e.organization_id=shop AND t.business_date<=last_day),
    'accounts',rows,
    'valid',unmapped=0 AND unique_codes AND opening=0 AND debits=credits AND closing=0
      AND assets=liabilities+equity+retained_result+review
  ) INTO result FROM totals;
  IF NOT (result->>'valid')::boolean THEN
    RAISE EXCEPTION 'Statements contain unmapped or unbalanced postings' USING ERRCODE='22000';
  END IF;
  RETURN result-'valid';
END;
$$;
CREATE FUNCTION public.shop_financial_statements(p_query jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT private.shop_financial_statements(p_query)
$$;
REVOKE ALL ON FUNCTION private.shop_financial_statements(jsonb),public.shop_financial_statements(jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.shop_financial_statements(jsonb),public.shop_financial_statements(jsonb)
  TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
