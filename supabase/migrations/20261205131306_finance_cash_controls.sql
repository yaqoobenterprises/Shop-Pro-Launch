-- Cash and wallets cannot spend future receipts; bank overdrafts remain explicitly visible.
CREATE OR REPLACE FUNCTION private.finance_finish(document UUID)
RETURNS JSONB LANGUAGE plpgsql SET search_path='' AS $$
DECLARE doc public.finance_documents; imbalance NUMERIC; result_receipt JSONB;
BEGIN
  SELECT * INTO doc FROM public.finance_documents WHERE id=document;
  SELECT COALESCE(sum(l.amount_paisa),0) INTO imbalance FROM public.finance_journal_lines l
    JOIN public.finance_journals j ON j.id=l.journal_id WHERE j.document_id=document;
  IF imbalance<>0 THEN RAISE EXCEPTION 'Journal does not balance'; END IF;
  -- Only affected cash/wallet accounts are scanned. All financial writers hold
  -- the shop settings lock, so concurrent withdrawals cannot both spend one balance.
  IF EXISTS(WITH affected AS (
    SELECT DISTINCT l.account_id FROM public.finance_journal_lines l JOIN public.finance_journals j ON j.id=l.journal_id
      JOIN public.finance_accounts a ON a.id=l.account_id WHERE j.document_id=document AND a.payment_kind IN ('CASH','WALLET')
  ), daily AS (
    SELECT l.account_id,d.business_date,sum(l.amount_paisa) movement FROM public.finance_journal_lines l
      JOIN affected a ON a.account_id=l.account_id JOIN public.finance_journals j ON j.id=l.journal_id
      JOIN public.finance_documents d ON d.id=j.document_id WHERE l.organization_id=doc.organization_id GROUP BY l.account_id,d.business_date
  ), running AS (
    SELECT business_date,sum(movement) OVER(PARTITION BY account_id ORDER BY business_date ROWS UNBOUNDED PRECEDING) balance FROM daily
  ) SELECT 1 FROM running WHERE business_date>=doc.business_date AND balance<0) THEN
    RAISE EXCEPTION 'Cash or wallet funds are insufficient on this date or a later date. Review the payment account and earlier receipts'; END IF;
  result_receipt:=jsonb_build_object('id',doc.id,'organizationId',doc.organization_id,'operationId',doc.operation_id,
    'number',doc.number,'kind',doc.kind,'businessDate',doc.business_date,'totalMinor',doc.total_paisa::TEXT,'postedAt',doc.created_at);
  UPDATE public.finance_operations SET receipt=result_receipt
    WHERE organization_id=doc.organization_id AND operation_id=doc.operation_id;
  INSERT INTO public.finance_audit(organization_id,actor_id,action,entity_id,details)
    VALUES(doc.organization_id,doc.created_by,'POST_'||doc.kind,doc.id,result_receipt);
  RETURN result_receipt;
END;
$$;


CREATE OR REPLACE FUNCTION private.finance_post_control(shop UUID, operation UUID, control_kind TEXT, payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE receipt JSONB; document UUID; entry JSONB; account public.finance_accounts; product public.finance_items;
  amount BIGINT; value_change BIGINT; total BIGINT:=0; counted BIGINT; expected BIGINT; quantity NUMERIC;
  party UUID:=(payload->>'partyId')::UUID; child UUID; asset public.finance_assets; actor UUID;
BEGIN
  IF control_kind NOT IN ('OPENING','ADJUSTMENT','STOCK_USE','STOCK_ADJUST','TRANSFER','EXPENSE','CAPITAL','DRAWING',
    'LOAN_IN','LOAN_OUT','ASSET_PURCHASE','DEPRECIATION','CASH_COUNT') THEN RAISE EXCEPTION 'Unknown control operation'; END IF;
  receipt:=private.finance_begin(shop,operation,control_kind,payload,
    CASE WHEN control_kind='CASH_COUNT' AND payload ? 'reconciliation' THEN 'FINANCE' WHEN control_kind IN ('STOCK_USE','EXPENSE','CASH_COUNT') THEN 'WRITE' WHEN control_kind='TRANSFER' THEN 'FINANCE' ELSE 'OWNER' END);
  IF receipt IS NOT NULL THEN RETURN receipt; END IF;
  actor:=auth.uid();
  amount:=private.finance_minor(COALESCE(payload->>'amountMinor','0'));
  document:=private.finance_document(shop,operation,control_kind,payload,party,amount);
  IF control_kind IN ('OPENING','ADJUSTMENT') THEN
    IF control_kind='OPENING' AND payload->>'verified' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Verify opening balances before activation'; END IF;
    IF control_kind='OPENING' AND payload->>'legacyReviewed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Review pending historical work on every device before activation'; END IF;
    IF jsonb_typeof(COALESCE(payload->'journal','[]')) IS DISTINCT FROM 'array' OR jsonb_array_length(COALESCE(payload->'journal','[]')) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Add a bounded opening/adjustment journal'; END IF;
    IF control_kind='ADJUSTMENT' AND NULLIF(btrim(payload->>'reason'),'') IS NULL THEN RAISE EXCEPTION 'Adjustment reason required'; END IF;
    FOR entry IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'journal','[]')) LOOP
      SELECT * INTO account FROM public.finance_accounts WHERE organization_id=shop AND id=(entry->>'accountId')::UUID AND active;
      IF NOT FOUND OR account.code IN ('1200','1500','1590') OR (control_kind='OPENING' AND account.kind IN ('INCOME','EXPENSE')) OR (control_kind='ADJUSTMENT' AND account.code IN ('1100','1300','2000','2100')) THEN
        RAISE EXCEPTION 'Use the corresponding stock, asset or party workflow for this account'; END IF;
      amount:=private.finance_minor(entry->>'amountMinor',true);
      IF control_kind='OPENING' AND ((account.code IN ('1100','1300') AND amount<0) OR (account.code IN ('2000','2100','2200') AND amount>0)) THEN
        RAISE EXCEPTION 'Opening party balance has the wrong direction'; END IF;
      PERFORM private.finance_line(document,account.id,amount,(entry->>'partyId')::UUID);
      IF control_kind='OPENING' AND amount<>0 AND account.code IN ('1100','2000') THEN
        child:=private.finance_document(shop,gen_random_uuid(),CASE WHEN account.code='1100' THEN 'OPENING_AR' ELSE 'OPENING_AP' END,
          jsonb_build_object('businessDate',payload->>'businessDate','referenceId',document,'dueDate',entry->>'dueDate'),(entry->>'partyId')::UUID,abs(amount));
      END IF;
    END LOOP;
    IF control_kind='OPENING' THEN
      FOR entry IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'stock','[]')) LOOP
        quantity:=private.finance_quantity(entry->>'quantity'); amount:=private.finance_minor(entry->>'valueMinor');
        PERFORM private.finance_stock(document,(entry->>'itemId')::UUID,quantity,amount);
        PERFORM private.finance_code(document,'1200',amount);
      END LOOP;
      FOR entry IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'assets','[]')) LOOP
        amount:=private.finance_minor(entry->>'costMinor'); counted:=private.finance_minor(COALESCE(entry->>'depreciationMinor','0'));
        INSERT INTO public.finance_assets(organization_id,name,acquisition_date,cost_paisa,depreciation_paisa,document_id)
          VALUES(shop,entry->>'name',(entry->>'acquisitionDate')::DATE,amount,counted,document);
        PERFORM private.finance_code(document,'1500',amount); PERFORM private.finance_code(document,'1590',-counted);
      END LOOP;
      UPDATE public.finance_settings SET state='ACTIVE' WHERE organization_id=shop;
    END IF;
  ELSIF control_kind IN ('STOCK_USE','STOCK_ADJUST') THEN
    IF jsonb_typeof(payload->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(payload->'lines') NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Add stock usage/correction lines'; END IF;
    IF control_kind='STOCK_ADJUST' AND NULLIF(btrim(payload->>'reason'),'') IS NULL THEN RAISE EXCEPTION 'Stock correction reason required'; END IF;
    FOR entry IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'lines','[]')) LOOP
      SELECT * INTO product FROM public.finance_items WHERE organization_id=shop AND id=(entry->>'itemId')::UUID;
      IF control_kind='STOCK_USE' AND product.kind IS DISTINCT FROM 'PAPER' THEN RAISE EXCEPTION 'Daily paper use requires a paper stock item'; END IF;
      quantity:=private.finance_quantity(entry->>'quantity');
      IF control_kind='STOCK_ADJUST' AND COALESCE(entry->>'direction','') NOT IN ('IN','OUT') THEN RAISE EXCEPTION 'Choose stock IN or OUT'; END IF;
      IF control_kind='STOCK_ADJUST' AND entry->>'direction'='IN' THEN
        amount:=private.finance_minor(entry->>'valueMinor');
        value_change:=private.finance_stock(document,product.id,quantity,amount);
      ELSE value_change:=private.finance_stock(document,product.id,-quantity); END IF;
      PERFORM private.finance_code(document,'1200',value_change);
      PERFORM private.finance_code(document,CASE WHEN control_kind='STOCK_USE' THEN '5010' ELSE '5020' END,-value_change);
    END LOOP;
  ELSIF control_kind='TRANSFER' THEN
    IF amount<=0 OR payload->>'fromAccountId'=payload->>'toAccountId' THEN RAISE EXCEPTION 'Choose different payment accounts and a positive amount'; END IF;
    PERFORM private.finance_cash(document,(payload->>'fromAccountId')::UUID,-amount);
    PERFORM private.finance_cash(document,(payload->>'toAccountId')::UUID,amount);
  ELSIF control_kind IN ('EXPENSE','CAPITAL','DRAWING','LOAN_IN','LOAN_OUT') THEN
    IF amount<=0 THEN RAISE EXCEPTION 'Amount must be greater than zero'; END IF;
    IF control_kind IN ('LOAN_IN','LOAN_OUT') AND party IS NULL THEN RAISE EXCEPTION 'Name the lender'; END IF;
    total:=private.finance_payments(document,COALESCE(payload->'payments','[]'),CASE WHEN control_kind IN ('CAPITAL','LOAN_IN') THEN 1 ELSE -1 END);
    IF total<>amount THEN RAISE EXCEPTION 'Payments must match the amount'; END IF;
    IF control_kind='LOAN_OUT' THEN
      counted:=private.finance_minor(COALESCE(payload->>'interestMinor','0'));
      IF counted>amount THEN RAISE EXCEPTION 'Interest exceeds payment'; END IF;
      SELECT -COALESCE(sum(l.amount_paisa),0)::BIGINT INTO expected FROM public.finance_journal_lines l
        JOIN public.finance_accounts a ON a.id=l.account_id WHERE l.organization_id=shop AND l.party_id=party AND a.code='2200';
      IF amount-counted>expected THEN RAISE EXCEPTION 'Principal repayment exceeds lender balance'; END IF;
      PERFORM private.finance_code(document,'2200',amount-counted,party); PERFORM private.finance_code(document,'6200',counted);
    ELSE
      PERFORM private.finance_code(document,CASE control_kind WHEN 'EXPENSE' THEN '6000' WHEN 'CAPITAL' THEN '3100'
        WHEN 'DRAWING' THEN '3200' ELSE '2200' END,amount*CASE WHEN control_kind IN ('CAPITAL','LOAN_IN') THEN -1 ELSE 1 END,party);
    END IF;
  ELSIF control_kind='ASSET_PURCHASE' THEN
    IF amount<=0 THEN RAISE EXCEPTION 'Equipment cost must be positive'; END IF;
    INSERT INTO public.finance_assets(organization_id,name,acquisition_date,cost_paisa,document_id)
      VALUES(shop,btrim(payload->>'name'),(payload->>'businessDate')::DATE,amount,document);
    PERFORM private.finance_code(document,'1500',amount);
    total:=private.finance_payments(document,COALESCE(payload->'payments','[]'),-1);
    IF total>amount THEN RAISE EXCEPTION 'Asset payments exceed cost'; END IF;
    PERFORM private.finance_code(document,'2000',total-amount,party);
    IF total>0 THEN INSERT INTO public.finance_allocations VALUES(shop,document,document,document,total); END IF;
  ELSIF control_kind='DEPRECIATION' THEN
    SELECT * INTO asset FROM public.finance_assets WHERE organization_id=shop AND id=(payload->>'assetId')::UUID AND active FOR UPDATE;
    IF NOT FOUND OR amount<=0 OR amount>asset.cost_paisa-asset.depreciation_paisa THEN RAISE EXCEPTION 'Invalid depreciation amount'; END IF;
    UPDATE public.finance_assets SET depreciation_paisa=depreciation_paisa+amount,version=version+1 WHERE id=asset.id;
    PERFORM private.finance_code(document,'6100',amount); PERFORM private.finance_code(document,'1590',-amount);
  ELSIF control_kind='CASH_COUNT' THEN
    IF jsonb_typeof(payload->'counts') IS DISTINCT FROM 'array' OR jsonb_array_length(payload->'counts') NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Add account counts'; END IF;
    FOR entry IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'counts','[]')) LOOP
      SELECT * INTO account FROM public.finance_accounts WHERE organization_id=shop AND id=(entry->>'accountId')::UUID AND payment AND active;
      IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active payment account'; END IF;
      counted:=private.finance_minor(entry->>'countedMinor',account.payment_kind='BANK');
      SELECT COALESCE(sum(l.amount_paisa),0)::BIGINT,COALESCE(max(d.sequence_number),0) INTO expected,total FROM public.finance_journal_lines l
        JOIN public.finance_journals j ON j.id=l.journal_id JOIN public.finance_documents d ON d.id=j.document_id
        WHERE l.organization_id=shop AND l.account_id=account.id AND d.business_date<=(payload->>'businessDate')::DATE;
      IF entry->>'expectedMinor' IS NOT NULL AND private.finance_minor(entry->>'expectedMinor',true)<>expected THEN
        RAISE EXCEPTION 'Account changed since the statement was loaded. Reload it before recording the count'; END IF;
      IF entry->>'expectedSequence' IS NOT NULL AND private.finance_minor(entry->>'expectedSequence')<>total THEN
        RAISE EXCEPTION 'Account entries changed since the statement was loaded. Reload before recording the review'; END IF;
      INSERT INTO public.finance_cash_counts VALUES(shop,document,account.id,expected,counted);
    END LOOP;
  END IF;
  RETURN private.finance_finish(document);
END;
$$;

CREATE OR REPLACE FUNCTION private.finance_period_control(shop UUID, operation UUID, control_kind TEXT, payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE receipt JSONB; document UUID; day DATE:=(payload->>'businessDate')::DATE;
  month DATE:=date_trunc('month',day)::DATE; account RECORD; count_row RECORD; balance BIGINT; report JSONB;
BEGIN
  IF control_kind NOT IN ('DAY_CHECK','MONTH_CLOSE','REOPEN') THEN RAISE EXCEPTION 'Unknown review operation'; END IF;
  receipt:=private.finance_begin(shop,operation,control_kind,payload,CASE WHEN control_kind='DAY_CHECK' THEN 'WRITE' ELSE 'OWNER' END);
  IF receipt IS NOT NULL THEN RETURN receipt; END IF;
  IF control_kind='DAY_CHECK' THEN
    IF payload->>'paperReviewed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Review daily paper usage, including zero use, before finishing'; END IF;
    FOR account IN SELECT a.id FROM public.finance_accounts a WHERE a.organization_id=shop AND a.active AND a.payment_kind='CASH' LOOP
      SELECT COALESCE(sum(l.amount_paisa),0)::BIGINT INTO balance FROM public.finance_journal_lines l
        JOIN public.finance_journals j ON j.id=l.journal_id JOIN public.finance_documents d ON d.id=j.document_id
        WHERE l.organization_id=shop AND l.account_id=account.id AND d.business_date<=day;
      SELECT c.expected_paisa,c.counted_paisa INTO count_row FROM public.finance_cash_counts c
        JOIN public.finance_documents d ON d.id=c.document_id WHERE c.organization_id=shop AND c.account_id=account.id AND d.business_date=day
        AND NOT EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.reference_id=d.id AND r.kind='REVERSAL')
        ORDER BY d.sequence_number DESC LIMIT 1;
      IF NOT FOUND OR count_row.expected_paisa<>balance OR count_row.counted_paisa<>balance THEN
        RAISE EXCEPTION 'Recount cash and resolve the difference before completing the day'; END IF;
    END LOOP;
  ELSE
    IF day<>(month+INTERVAL '1 month -1 day')::DATE THEN RAISE EXCEPTION 'Period review must use the final day of the month'; END IF;
    IF control_kind='MONTH_CLOSE' THEN
      IF payload->>'bankReviewed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Confirm bank and wallet reconciliation'; END IF;
      report:=private.finance_report(shop,month,day);
      IF (report->>'provisional')::BOOLEAN OR report->'reconciliation'->>'inventoryDifferenceMinor'<>'0'
        OR report->'reconciliation'->>'receivablesDifferenceMinor'<>'0' OR report->'reconciliation'->>'payablesDifferenceMinor'<>'0' THEN
        RAISE EXCEPTION 'Finish daily checks and resolve accounting reconciliation differences'; END IF;
      INSERT INTO public.finance_periods(organization_id,month_start,closed) VALUES(shop,month,true)
        ON CONFLICT(organization_id,month_start) DO UPDATE SET closed=true;
    ELSE
      IF NULLIF(btrim(payload->>'reason'),'') IS NULL THEN RAISE EXCEPTION 'Reopening reason required'; END IF;
      UPDATE public.finance_periods SET closed=false WHERE organization_id=shop AND month_start=month AND closed;
      IF NOT FOUND THEN RAISE EXCEPTION 'This month is not closed'; END IF;
    END IF;
  END IF;
  document:=private.finance_document(shop,operation,control_kind,payload);
  RETURN private.finance_finish(document);
END;
$$;
