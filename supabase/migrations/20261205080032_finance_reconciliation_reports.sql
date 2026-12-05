CREATE FUNCTION private.finance_report(shop UUID, since DATE, until DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE trial JSONB; aging JSONB; stock JSONB; party_balances JSONB; cash JSONB; missing_days JSONB;
  inventory_gl BIGINT; inventory_value BIGINT; ar_gl BIGINT; ap_gl BIGINT; ar_open BIGINT; ap_open BIGINT;
  net BIGINT; result JSONB;
BEGIN
  PERFORM private.finance_actor(shop,'FINANCE');
  IF since IS NULL OR until IS NULL OR since>until OR until-since>366 OR until>(now() AT TIME ZONE 'Asia/Karachi')::DATE THEN
    RAISE EXCEPTION 'Choose a report range of at most 367 days through today'; END IF;
  WITH balances AS (
    SELECT a.id,a.code,a.name,a.kind,a.payment,a.payment_kind,
      COALESCE(sum(l.amount_paisa) FILTER(WHERE d.business_date<=until),0)::BIGINT balance,
      COALESCE(sum(l.amount_paisa) FILTER(WHERE d.business_date BETWEEN since AND until),0)::BIGINT movement
    FROM public.finance_accounts a LEFT JOIN public.finance_journal_lines l ON l.account_id=a.id AND l.organization_id=shop
      LEFT JOIN public.finance_journals j ON j.id=l.journal_id LEFT JOIN public.finance_documents d ON d.id=j.document_id
    WHERE a.organization_id=shop GROUP BY a.id
  ) SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'code',code,'name',name,'kind',kind,'payment',payment,
      'paymentKind',payment_kind,'balanceMinor',balance::TEXT,'movementMinor',movement::TEXT) ORDER BY code),'[]'),
    COALESCE(sum(balance) FILTER(WHERE code='1200'),0),COALESCE(sum(balance) FILTER(WHERE code='1100'),0),
    COALESCE(sum(balance) FILTER(WHERE code='2000'),0),COALESCE(sum(movement) FILTER(WHERE kind IN ('INCOME','EXPENSE')),0)
    INTO trial,inventory_gl,ar_gl,ap_gl,net FROM balances;
  WITH invoices AS (
    SELECT d.id,d.number,d.kind,d.party_id,p.name,d.business_date,d.due_date,d.total_paisa,
      d.total_paisa-COALESCE((SELECT sum(a.amount_paisa) FROM public.finance_allocations a
        JOIN public.finance_documents e ON e.id=a.event_id WHERE a.organization_id=shop AND a.invoice_id=d.id AND e.business_date<=until),0)::BIGINT outstanding
    FROM public.finance_documents d JOIN public.finance_parties p ON p.id=d.party_id AND p.organization_id=shop
    WHERE d.organization_id=shop AND d.business_date<=until AND d.kind IN ('SALE','AGENCY','OPENING_AR','PURCHASE','ASSET_PURCHASE','AGENCY_AP','OPENING_AP')
      AND NOT EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.kind='REVERSAL' AND r.business_date<=until
        AND r.reference_id=CASE WHEN d.kind IN ('AGENCY_AP','OPENING_AR','OPENING_AP') THEN d.reference_id ELSE d.id END)
  ) SELECT jsonb_build_object('rows',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'number',number,'kind',kind,
      'partyId',party_id,'name',name,'businessDate',business_date,'dueDate',due_date,'outstandingMinor',outstanding::TEXT,
      'daysOverdue',CASE WHEN due_date IS NULL THEN NULL ELSE greatest(until-due_date,0) END) ORDER BY business_date,id)
      FROM (SELECT * FROM invoices WHERE outstanding<>0 ORDER BY business_date,id LIMIT 1000) bounded),'[]'),
      'complete',(SELECT count(*)<=1000 FROM invoices WHERE outstanding<>0)),
    COALESCE(sum(outstanding) FILTER(WHERE kind IN ('SALE','AGENCY','OPENING_AR')),0),
    COALESCE(sum(outstanding) FILTER(WHERE kind IN ('PURCHASE','ASSET_PURCHASE','AGENCY_AP','OPENING_AP')),0)
    INTO aging,ar_open,ap_open FROM invoices;
  SELECT COALESCE(sum(m.value_paisa),0)::BIGINT INTO inventory_value FROM public.finance_stock_movements m
    WHERE m.organization_id=shop AND m.business_date<=until;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'name',name,'unit',unit,'quantity',quantity::TEXT,'valueMinor',value::TEXT) ORDER BY id),'[]') INTO stock
    FROM (SELECT i.id,i.name,i.unit,COALESCE(sum(m.quantity),0) quantity,COALESCE(sum(m.value_paisa),0)::BIGINT value
      FROM public.finance_items i LEFT JOIN public.finance_stock_movements m ON m.item_id=i.id AND m.organization_id=shop AND m.business_date<=until
      WHERE i.organization_id=shop AND i.kind IN ('GOODS','PAPER') GROUP BY i.id ORDER BY i.id LIMIT 1000) bounded;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('partyId',party_id,'name',name,'code',code,'balanceMinor',balance::TEXT) ORDER BY party_id,code),'[]') INTO party_balances
    FROM (SELECT p.id party_id,p.name,a.code,sum(l.amount_paisa)::BIGINT balance FROM public.finance_journal_lines l
      JOIN public.finance_accounts a ON a.id=l.account_id JOIN public.finance_parties p ON p.id=l.party_id
      JOIN public.finance_journals j ON j.id=l.journal_id JOIN public.finance_documents d ON d.id=j.document_id
      WHERE l.organization_id=shop AND d.business_date<=until AND a.code IN ('1100','1300','2000','2100','2200')
      GROUP BY p.id,a.code HAVING sum(l.amount_paisa)<>0 ORDER BY p.id,a.code LIMIT 1000) bounded;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('documentId',c.document_id,'accountId',c.account_id,'businessDate',d.business_date,
    'expectedMinor',c.expected_paisa::TEXT,'countedMinor',c.counted_paisa::TEXT,'differenceMinor',(c.counted_paisa-c.expected_paisa)::TEXT)
    ORDER BY d.business_date DESC,d.created_at DESC),'[]') INTO cash FROM public.finance_cash_counts c
    JOIN public.finance_documents d ON d.id=c.document_id WHERE c.organization_id=shop AND d.business_date BETWEEN since AND until
    AND NOT EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.reference_id=d.id AND r.kind='REVERSAL' AND r.business_date<=until);
  SELECT COALESCE(jsonb_agg(business_day ORDER BY business_day),'[]') INTO missing_days FROM (
    SELECT d.business_date AS business_day,max(d.sequence_number) latest FROM public.finance_documents d WHERE d.organization_id=shop
      AND d.business_date BETWEEN since AND until AND d.kind NOT IN ('DAY_CHECK','MONTH_CLOSE','REOPEN','OPENING_AR','OPENING_AP','AGENCY_AP')
    GROUP BY d.business_date) trading WHERE NOT EXISTS(SELECT 1 FROM public.finance_documents c WHERE c.organization_id=shop
      AND c.kind='DAY_CHECK' AND c.business_date=trading.business_day AND c.sequence_number>trading.latest);
  result:=jsonb_build_object('source','CLOUD','asOf',now(),'from',since,'to',until,'currency','PKR','trialBalance',trial,
    'profitMinor',(-net)::TEXT,'aging',aging,'stock',stock,'partyBalances',party_balances,'cashCounts',cash,
    'detailLimit',1000,'provisional',jsonb_array_length(missing_days)>0,'uncheckedDays',missing_days,
    'reconciliation',jsonb_build_object('inventoryDifferenceMinor',(inventory_gl-inventory_value)::TEXT,
      'receivablesDifferenceMinor',(ar_gl-ar_open)::TEXT,'payablesDifferenceMinor',(ap_gl+ap_open)::TEXT));
  RETURN result;
END;
$$;
CREATE FUNCTION public.finance_report(p_org UUID,p_from DATE,p_to DATE)
RETURNS JSONB LANGUAGE sql STABLE SET search_path='' AS $$ SELECT private.finance_report(p_org,p_from,p_to); $$;
REVOKE ALL ON FUNCTION private.finance_report(UUID,DATE,DATE),public.finance_report(UUID,DATE,DATE) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_report(UUID,DATE,DATE),public.finance_report(UUID,DATE,DATE) TO authenticated;
