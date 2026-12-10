BEGIN;

CREATE TABLE public.inventory_document_reversals (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  document_id uuid NOT NULL,
  business_date date NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  payment_revision bigint NOT NULL CHECK (payment_revision >= 0),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, document_id),
  FOREIGN KEY (organization_id, document_id) REFERENCES public.inventory_documents(organization_id, id)
);

CREATE INDEX inventory_document_reversals_shop_date ON public.inventory_document_reversals (organization_id, business_date DESC);
ALTER TABLE public.inventory_document_reversals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inventory_document_reversals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.inventory_document_reversals TO authenticated;
CREATE POLICY inventory_read ON public.inventory_document_reversals FOR SELECT TO authenticated
USING (private.is_org_member(organization_id) AND (SELECT private.current_user_meets_mfa_requirement()));

ALTER TABLE public.inventory_movements
  ADD CONSTRAINT inventory_movements_org_id_key UNIQUE (organization_id, id),
  ADD COLUMN reverses_movement_id uuid UNIQUE,
  ADD COLUMN document_reversal_id uuid,
  ADD CONSTRAINT inventory_movements_reverses_fkey
    FOREIGN KEY (organization_id, reverses_movement_id) REFERENCES public.inventory_movements(organization_id, id),
  ADD CONSTRAINT inventory_movements_document_reversal_fkey
    FOREIGN KEY (organization_id, document_reversal_id) REFERENCES public.inventory_document_reversals(organization_id, id),
  ADD CONSTRAINT inventory_movements_reversal_check CHECK (
    (reverses_movement_id IS NULL) = (document_reversal_id IS NULL) AND id IS DISTINCT FROM reverses_movement_id
  );

ALTER TABLE public.inventory_payments
  ADD COLUMN reverses_payment_id uuid UNIQUE,
  ADD COLUMN document_reversal_id uuid,
  ADD COLUMN reversal_reason text,
  ADD CONSTRAINT inventory_payments_reverses_fkey
    FOREIGN KEY (organization_id, reverses_payment_id) REFERENCES public.inventory_payments(organization_id, id),
  ADD CONSTRAINT inventory_payments_document_reversal_fkey
    FOREIGN KEY (organization_id, document_reversal_id) REFERENCES public.inventory_document_reversals(organization_id, id),
  ADD CONSTRAINT inventory_payments_reversal_check CHECK (
    (reverses_payment_id IS NULL AND document_reversal_id IS NULL AND reversal_reason IS NULL)
    OR (reverses_payment_id IS NOT NULL AND id <> reverses_payment_id
        AND reversal_reason IS NOT NULL AND length(btrim(reversal_reason)) BETWEEN 1 AND 500)
  );

ALTER TABLE public.account_ledger_entries
  DROP CONSTRAINT account_ledger_entries_inventory_type_check,
  ADD CONSTRAINT account_ledger_entries_inventory_type_check CHECK (
    CASE WHEN inventory_payment_id IS NULL THEN entry_type NOT IN ('INVENTORY_RECEIPT', 'INVENTORY_PAYMENT')
         ELSE entry_type IN ('INVENTORY_RECEIPT', 'INVENTORY_PAYMENT', 'REVERSAL') END
  );

CREATE OR REPLACE VIEW public.inventory_document_balances WITH (security_invoker = true) AS
SELECT d.organization_id, d.id, d.document_number, d.kind, d.business_date, d.due_date,
       d.party_id, d.reference, d.note, d.total_paisa, d.cogs_paisa,
       coalesce(p.paid_paisa, 0)::bigint AS paid_paisa,
       CASE WHEN d.kind IN ('sale', 'purchase') AND r.id IS NULL
            THEN d.total_paisa - coalesce(p.paid_paisa, 0)::bigint
            ELSE 0 END AS due_paisa,
       r.id AS reversal_id, r.business_date AS reversed_on, r.reason AS reversal_reason, p.payment_revision
FROM public.inventory_documents d
LEFT JOIN public.inventory_document_reversals r ON r.organization_id = d.organization_id AND r.document_id = d.id
LEFT JOIN LATERAL (
  SELECT sum(CASE WHEN reverses_payment_id IS NULL THEN amount_paisa ELSE -amount_paisa END) AS paid_paisa,
         count(*) AS payment_revision
  FROM public.inventory_payments
  WHERE organization_id = d.organization_id AND document_id = d.id
) p ON true;

CREATE OR REPLACE FUNCTION private.apply_account_delta(
  target_account_id uuid, target_org_id uuid, delta_paisa bigint, target_entry_type text,
  target_date date, target_user_id uuid, target_transaction_id uuid, target_transfer_id uuid,
  target_inventory_payment_id uuid
)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE new_balance bigint;
BEGIN
  IF delta_paisa = 0 THEN RETURN; END IF;
  UPDATE public.payment_accounts
  SET balance_paisa = balance_paisa + delta_paisa,
      current_balance = (balance_paisa + delta_paisa)::numeric / 100
  WHERE id = target_account_id AND organization_id = target_org_id
    AND (is_active OR (target_inventory_payment_id IS NOT NULL AND target_entry_type = 'REVERSAL'))
  RETURNING balance_paisa INTO new_balance;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account does not belong to this shop or is inactive'; END IF;
  INSERT INTO public.account_ledger_entries(
    organization_id, account_id, transaction_id, transfer_id, entry_type,
    amount_paisa, balance_after_paisa, business_date, created_by, inventory_payment_id
  ) VALUES (
    target_org_id, target_account_id, target_transaction_id, target_transfer_id, target_entry_type,
    delta_paisa, new_balance, target_date, target_user_id, target_inventory_payment_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION private.record_inventory_payment(
  target_shop uuid, payment_key uuid, target_document uuid, target_account uuid, paid_on date, paid_amount bigint
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := private.lock_inventory(target_shop);
DECLARE receipt public.inventory_payments%ROWTYPE;
DECLARE document public.inventory_document_balances%ROWTYPE;
BEGIN
  SELECT * INTO receipt FROM public.inventory_payments WHERE id = payment_key;
  IF FOUND THEN
    IF (receipt.organization_id, receipt.document_id, receipt.account_id, receipt.business_date, receipt.amount_paisa)
       IS DISTINCT FROM (target_shop, target_document, target_account, paid_on, paid_amount)
       OR receipt.reverses_payment_id IS NOT NULL THEN
      RAISE EXCEPTION 'This payment reference was already used';
    END IF;
    RETURN receipt.id;
  END IF;
  SELECT * INTO document FROM public.inventory_document_balances WHERE organization_id = target_shop AND id = target_document;
  IF NOT FOUND OR document.kind NOT IN ('sale', 'purchase') THEN RAISE EXCEPTION 'Choose a sale or bill from this shop'; END IF;
  IF document.reversal_id IS NOT NULL THEN RAISE EXCEPTION 'This document has been reversed'; END IF;
  IF paid_on IS NULL OR paid_on < document.business_date OR paid_on > private.inventory_today(target_shop) THEN
    RAISE EXCEPTION 'Payment date must be between the document date and today';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.inventory_payments
    WHERE organization_id = target_shop AND document_id = target_document
      AND reverses_payment_id IS NOT NULL AND business_date > paid_on
  ) THEN
    RAISE EXCEPTION 'The payment date precedes a payment reversal for this document';
  END IF;
  IF paid_amount IS NULL OR paid_amount <= 0 OR paid_amount > document.due_paisa THEN
    RAISE EXCEPTION 'Payment must be positive and within the outstanding balance';
  END IF;
  INSERT INTO public.inventory_payments(id, organization_id, document_id, account_id, business_date, amount_paisa, created_by)
  VALUES (payment_key, target_shop, target_document, target_account, paid_on, paid_amount, actor);
  PERFORM private.apply_account_delta(
    target_account, target_shop, CASE WHEN document.kind = 'sale' THEN paid_amount ELSE -paid_amount END,
    CASE WHEN document.kind = 'sale' THEN 'INVENTORY_RECEIPT' ELSE 'INVENTORY_PAYMENT' END,
    paid_on, actor, NULL, NULL, payment_key
  );
  RETURN payment_key;
END;
$$;

-- Used by both standalone payment corrections and complete document reversals.
-- The caller has already taken the inventory lock and verified the tenant.
CREATE FUNCTION private.post_inventory_payment_reversal(
  original public.inventory_payments, reversal_key uuid, reason text, reversed_on date, actor uuid, parent_reversal uuid
)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE original_delta bigint;
BEGIN
  SELECT amount_paisa INTO STRICT original_delta FROM public.account_ledger_entries
  WHERE organization_id = original.organization_id AND inventory_payment_id = original.id;
  INSERT INTO public.inventory_payments (
    id, organization_id, document_id, account_id, business_date, amount_paisa, created_by,
    reverses_payment_id, document_reversal_id, reversal_reason
  ) VALUES (
    reversal_key, original.organization_id, original.document_id, original.account_id, reversed_on, original.amount_paisa, actor,
    original.id, parent_reversal, reason
  );
  PERFORM private.apply_account_delta(
    original.account_id, original.organization_id, -original_delta, 'REVERSAL',
    reversed_on, actor, NULL, NULL, reversal_key
  );
END;
$$;

CREATE FUNCTION private.reverse_inventory_payment(target_shop uuid, reversal_key uuid, target_payment uuid, reason text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := private.lock_inventory(target_shop);
DECLARE original public.inventory_payments%ROWTYPE;
DECLARE existing public.inventory_payments%ROWTYPE;
DECLARE document public.inventory_document_balances%ROWTYPE;
DECLARE reversed_on date := private.inventory_today(target_shop);
BEGIN
  reason := btrim(reason);
  IF reason IS NULL OR length(reason) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Enter a reversal reason'; END IF;
  SELECT * INTO existing FROM public.inventory_payments WHERE id = reversal_key;
  IF FOUND THEN
    IF (existing.organization_id, existing.reverses_payment_id, existing.reversal_reason)
       IS DISTINCT FROM (target_shop, target_payment, reason)
       OR existing.document_reversal_id IS NOT NULL THEN
      RAISE EXCEPTION 'This reversal reference was already used';
    END IF;
    RETURN reversal_key;
  END IF;
  SELECT * INTO original FROM public.inventory_payments WHERE organization_id = target_shop AND id = target_payment;
  IF NOT FOUND OR original.reverses_payment_id IS NOT NULL THEN RAISE EXCEPTION 'Choose an original payment from this shop'; END IF;
  IF EXISTS (SELECT 1 FROM public.inventory_payments WHERE organization_id = target_shop AND reverses_payment_id = target_payment) THEN
    RAISE EXCEPTION 'This payment has already been reversed';
  END IF;
  IF original.business_date > reversed_on THEN RAISE EXCEPTION 'The original payment date is after today'; END IF;
  SELECT * INTO STRICT document FROM public.inventory_document_balances WHERE organization_id = target_shop AND id = original.document_id;
  IF document.reversal_id IS NOT NULL THEN RAISE EXCEPTION 'This document has been reversed'; END IF;
  IF document.party_id IS NULL THEN
    RAISE EXCEPTION 'Reverse the whole document to correct an anonymous cash sale or bill';
  END IF;
  PERFORM private.post_inventory_payment_reversal(original, reversal_key, reason, reversed_on, actor, NULL);
  RETURN reversal_key;
END;
$$;

CREATE FUNCTION public.reverse_inventory_payment(target_shop uuid, reversal_key uuid, target_payment uuid, reason text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.reverse_inventory_payment(target_shop, reversal_key, target_payment, reason) $$;

REVOKE ALL ON FUNCTION private.post_inventory_payment_reversal(public.inventory_payments, uuid, text, date, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.reverse_inventory_payment(uuid, uuid, uuid, text),
  public.reverse_inventory_payment(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.reverse_inventory_payment(uuid, uuid, uuid, text),
  public.reverse_inventory_payment(uuid, uuid, uuid, text) TO authenticated;

COMMIT;
