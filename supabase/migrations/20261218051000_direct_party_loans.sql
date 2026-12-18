-- Direct cash lending and borrowing. Reuse party debt, FIFO allocation and cash ledger.
-- Loan principal is never an income/expense, opening balance or owner equity entry.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.party_documents
  DROP CONSTRAINT party_documents_kind_check,
  ADD COLUMN loan_account_id uuid,
  ADD CONSTRAINT party_documents_kind_check CHECK(kind IN ('OPENING','SALE','BILL','LOAN')),
  ADD CONSTRAINT party_documents_loan_account_check CHECK((kind='LOAN')=(loan_account_id IS NOT NULL) AND (kind<>'LOAN' OR credit_workspace)),
  ADD CONSTRAINT party_documents_loan_account_fk FOREIGN KEY(loan_account_id,organization_id) REFERENCES public.payment_accounts(id,organization_id),
  ADD CONSTRAINT party_documents_shop_id_unique UNIQUE(organization_id,id);

ALTER TABLE public.account_ledger_entries
  ADD COLUMN party_document_id uuid,
  ADD CONSTRAINT account_ledger_loan_document_fk FOREIGN KEY(organization_id,party_document_id)
    REFERENCES public.party_documents(organization_id,id),
  ADD CONSTRAINT account_ledger_loan_source_check CHECK(party_document_id IS NULL OR num_nonnulls(transaction_id,transfer_id,inventory_payment_id,party_payment_id)=0),
  ADD CONSTRAINT account_ledger_loan_type_check CHECK((party_document_id IS NOT NULL)=(entry_type IN ('LOAN_LENT','LOAN_BORROWED','LOAN_REVERSAL'))),
  DROP CONSTRAINT account_ledger_entries_entry_type_check,
  ADD CONSTRAINT account_ledger_entries_entry_type_check CHECK(entry_type IN (
    'OPENING_BALANCE','INCOME','EXPENSE','CAPITAL','INVESTMENT','WITHDRAWAL','ADJUSTMENT','TRANSFER_IN','TRANSFER_OUT','REVERSAL',
    'INVENTORY_RECEIPT','INVENTORY_PAYMENT','CUSTOMER_RECEIPT','SUPPLIER_PAYMENT','PARTY_REVERSAL','LOAN_LENT','LOAN_BORROWED','LOAN_REVERSAL'));
CREATE UNIQUE INDEX account_ledger_loan_original ON public.account_ledger_entries(party_document_id)
  WHERE party_document_id IS NOT NULL AND entry_type<>'LOAN_REVERSAL';
CREATE UNIQUE INDEX account_ledger_loan_reversal ON public.account_ledger_entries(party_document_id)
  WHERE party_document_id IS NOT NULL AND entry_type='LOAN_REVERSAL';

-- This private helper is called only after the verified party write locks the shop and account.
CREATE FUNCTION private.party_loan_cash(d public.party_documents,party_kind text,reverse boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE delta bigint; balance bigint; original public.account_ledger_entries;
BEGIN
  IF d.kind<>'LOAN' OR d.loan_account_id IS NULL OR party_kind NOT IN ('customer','vendor') THEN
    RAISE EXCEPTION 'Invalid loan posting' USING ERRCODE='22023';
  END IF;
  delta:=d.amount_minor*CASE WHEN party_kind='customer' THEN -1 ELSE 1 END;
  IF reverse THEN
    SELECT * INTO STRICT original FROM public.account_ledger_entries WHERE organization_id=d.organization_id
      AND party_document_id=d.id AND entry_type=CASE WHEN party_kind='customer' THEN 'LOAN_LENT' ELSE 'LOAN_BORROWED' END;
    IF original.amount_paisa<>delta OR original.account_id<>d.loan_account_id THEN
      RAISE EXCEPTION 'Original loan cash movement could not be verified';
    END IF;
    delta:=-original.amount_paisa;
  END IF;
  UPDATE public.payment_accounts SET balance_paisa=balance_paisa+delta,current_balance=(balance_paisa+delta)::numeric/100
    WHERE id=d.loan_account_id AND organization_id=d.organization_id AND (is_active OR reverse)
      AND (balance_paisa::numeric+delta) BETWEEN -9007199254740991 AND 9007199254740991
    RETURNING balance_paisa INTO balance;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cash/bank account is unavailable, inactive or exceeds the supported balance'; END IF;
  INSERT INTO public.account_ledger_entries(organization_id,account_id,party_document_id,entry_type,amount_paisa,balance_after_paisa,business_date,created_by)
    VALUES(d.organization_id,d.loan_account_id,d.id,CASE WHEN reverse THEN 'LOAN_REVERSAL' WHEN party_kind='customer' THEN 'LOAN_LENT' ELSE 'LOAN_BORROWED' END,
      delta,balance,CASE WHEN reverse THEN private.party_today(d.organization_id) ELSE d.business_date END,auth.uid());
END $$;
REVOKE ALL ON FUNCTION private.party_loan_cash(public.party_documents,text,boolean) FROM PUBLIC,anon,authenticated;

-- Older party-write callers must never void a loan without its cash reversal.
CREATE FUNCTION private.guard_loan_document() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF OLD.kind='LOAN' THEN
    IF NEW.kind IS DISTINCT FROM OLD.kind OR NEW.loan_account_id IS DISTINCT FROM OLD.loan_account_id
      OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor OR NEW.party_id IS DISTINCT FROM OLD.party_id
      OR NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.business_date IS DISTINCT FROM OLD.business_date
      OR (OLD.voided_at IS NOT NULL AND NEW.voided_at IS DISTINCT FROM OLD.voided_at) THEN
      RAISE EXCEPTION 'Posted loan details are immutable; cancel and record a correction';
    END IF;
    IF OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM public.account_ledger_entries WHERE organization_id=OLD.organization_id AND party_document_id=OLD.id
        AND entry_type='LOAN_REVERSAL') THEN RAISE EXCEPTION 'Cancel this loan from its account statement'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER loan_document_guard BEFORE UPDATE ON public.party_documents FOR EACH ROW EXECUTE FUNCTION private.guard_loan_document();
REVOKE ALL ON FUNCTION private.guard_loan_document() FROM PUBLIC,anon,authenticated;
COMMIT;
