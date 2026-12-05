CREATE FUNCTION private.finance_period_control(shop UUID, operation UUID, control_kind TEXT, payload JSONB)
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
        ORDER BY d.created_at DESC,d.id DESC LIMIT 1;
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
CREATE FUNCTION public.finance_period_control(p_org UUID,p_operation UUID,p_kind TEXT,p_payload JSONB)
RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_period_control(p_org,p_operation,p_kind,p_payload); $$;
REVOKE ALL ON FUNCTION private.finance_period_control(UUID,UUID,TEXT,JSONB),public.finance_period_control(UUID,UUID,TEXT,JSONB) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_period_control(UUID,UUID,TEXT,JSONB),public.finance_period_control(UUID,UUID,TEXT,JSONB) TO authenticated;

-- Stale apps cannot keep writing the historical cashbook after owner activation.
CREATE FUNCTION private.finance_legacy_guard()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE shop UUID; active_books BOOLEAN;
BEGIN
  shop:=CASE WHEN TG_OP='DELETE' THEN OLD.organization_id ELSE NEW.organization_id END;
  SELECT state='ACTIVE' INTO active_books FROM public.finance_settings WHERE organization_id=shop FOR UPDATE;
  IF active_books THEN RAISE EXCEPTION 'Historical cashbook is read-only after accounting cutover; keep this work for owner review'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['transactions','payment_accounts','account_transfers','account_ledger_entries','account_transactions',
    'sales','sale_items','stock_movements','expenses','daily_closings','products','services','service_components','customers'] LOOP
    IF to_regclass('public.'||t) IS NOT NULL THEN
      EXECUTE format('CREATE TRIGGER a_finance_legacy_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.finance_legacy_guard()',t);
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.finance_legacy_guard() FROM PUBLIC,anon,authenticated;
