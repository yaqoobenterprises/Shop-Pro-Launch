BEGIN;

-- Extend the existing account posting primitive with a third possible source.
CREATE FUNCTION private.apply_account_delta(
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
  WHERE id = target_account_id AND organization_id = target_org_id AND is_active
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

CREATE OR REPLACE FUNCTION private.apply_account_delta(
  target_account_id uuid, target_org_id uuid, delta_paisa bigint, target_entry_type text,
  target_date date, target_user_id uuid, target_transaction_id uuid DEFAULT NULL, target_transfer_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  SELECT private.apply_account_delta(target_account_id, target_org_id, delta_paisa, target_entry_type,
    target_date, target_user_id, target_transaction_id, target_transfer_id, NULL::uuid)
$$;

CREATE FUNCTION private.record_inventory_payment(
  target_shop uuid, payment_key uuid, target_document uuid, target_account uuid, paid_on date, paid_amount bigint
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := private.lock_inventory(target_shop);
DECLARE receipt public.inventory_payments%ROWTYPE;
DECLARE document public.inventory_documents%ROWTYPE;
DECLARE already_paid numeric;
BEGIN
  SELECT * INTO receipt FROM public.inventory_payments WHERE id = payment_key;
  IF FOUND THEN
    IF (receipt.organization_id, receipt.document_id, receipt.account_id, receipt.business_date, receipt.amount_paisa)
       IS DISTINCT FROM (target_shop, target_document, target_account, paid_on, paid_amount) THEN
      RAISE EXCEPTION 'This payment reference was already used';
    END IF;
    RETURN receipt.id;
  END IF;
  SELECT * INTO document FROM public.inventory_documents WHERE organization_id = target_shop AND id = target_document;
  IF NOT FOUND OR document.kind NOT IN ('sale', 'purchase') THEN RAISE EXCEPTION 'Choose a sale or bill from this shop'; END IF;
  IF paid_on IS NULL OR paid_on < document.business_date OR paid_on > private.inventory_today(target_shop) THEN
    RAISE EXCEPTION 'Payment date must be between the document date and today';
  END IF;
  SELECT coalesce(sum(amount_paisa), 0) INTO already_paid
  FROM public.inventory_payments WHERE organization_id = target_shop AND document_id = target_document;
  IF paid_amount IS NULL OR paid_amount <= 0 OR paid_amount + already_paid > document.total_paisa THEN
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

CREATE FUNCTION private.record_inventory_document(target_shop uuid, document_key uuid, payload jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := private.lock_inventory(target_shop);
DECLARE existing public.inventory_documents%ROWTYPE;
DECLARE document_kind text := payload->>'kind';
DECLARE document_date date := (payload->>'business_date')::date;
DECLARE target_due_date date := (payload->>'due_date')::date;
DECLARE target_party uuid := (payload->>'party_id')::uuid;
DECLARE pay_now bigint := coalesce((payload->>'paid_paisa')::bigint, 0);
DECLARE line record;
DECLARE component record;
DECLARE item public.inventory_items%ROWTYPE;
DECLARE line_key uuid;
DECLARE line_total bigint;
DECLARE total numeric := 0;
DECLARE cogs numeric := 0;
DECLARE stock_delta numeric;
BEGIN
  SELECT * INTO existing FROM public.inventory_documents WHERE id = document_key;
  IF FOUND THEN
    IF existing.organization_id <> target_shop OR existing.request_data IS DISTINCT FROM payload THEN
      RAISE EXCEPTION 'This document reference was already used';
    END IF;
    RETURN existing.id;
  END IF;
  IF document_kind IS NULL OR document_kind NOT IN ('opening', 'count', 'purchase', 'sale')
     OR document_date IS NULL OR document_date > private.inventory_today(target_shop)
     OR jsonb_typeof(payload->'lines') IS DISTINCT FROM 'array'
     OR jsonb_array_length(payload->'lines') NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Choose a valid date and add between one and 50 lines';
  END IF;
  IF EXISTS (SELECT 1 FROM public.inventory_documents WHERE organization_id = target_shop AND business_date > document_date) THEN
    RAISE EXCEPTION 'The date precedes posted inventory activity. Use the latest inventory date or later';
  END IF;
  IF target_party IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.inventory_parties WHERE organization_id = target_shop AND id = target_party
      AND kind = CASE WHEN document_kind = 'sale' THEN 'customer' WHEN document_kind = 'purchase' THEN 'vendor' END
  ) THEN RAISE EXCEPTION 'Choose a matching customer or vendor from this shop'; END IF;
  IF document_kind = 'count' AND nullif(btrim(payload->>'note'), '') IS NULL THEN
    RAISE EXCEPTION 'Enter the reason for the physical count correction';
  END IF;

  INSERT INTO public.inventory_documents(id, organization_id, kind, business_date, due_date, party_id, reference,
                                         note, total_paisa, created_by, request_data)
  VALUES (document_key, target_shop, document_kind, document_date, target_due_date, target_party,
          nullif(btrim(payload->>'reference'), ''), nullif(btrim(payload->>'note'), ''), 0, actor, payload);
  FOR line IN SELECT * FROM jsonb_to_recordset(payload->'lines')
    AS r(item_id uuid, quantity numeric, unit_price_paisa numeric)
  LOOP
    SELECT * INTO item FROM public.inventory_items WHERE organization_id = target_shop AND id = line.item_id;
    IF NOT FOUND OR (item.kind <> 'stock' AND document_kind <> 'sale') THEN
      RAISE EXCEPTION 'Choose an eligible item from this shop';
    END IF;
    IF line.quantity IS NULL OR line.quantity < 0 OR line.quantity > 99999999999999
       OR (document_kind <> 'count' AND line.quantity = 0)
       OR scale(trim_scale(line.quantity)) > 4
       OR line.unit_price_paisa IS NULL OR line.unit_price_paisa NOT BETWEEN 0 AND 99999999999999
       OR scale(trim_scale(line.unit_price_paisa)) > 0 THEN
      RAISE EXCEPTION 'Enter a valid quantity and unit price';
    END IF;
    IF document_kind = 'opening' AND EXISTS (
      SELECT 1 FROM public.inventory_movements WHERE organization_id = target_shop AND item_id = item.id
    ) THEN RAISE EXCEPTION 'Opening stock can only be entered before the first movement for %', item.name; END IF;
    IF document_kind = 'purchase' AND line.unit_price_paisa = 0 THEN
      RAISE EXCEPTION 'Enter the purchase cost for %', item.name;
    END IF;

    stock_delta := CASE WHEN document_kind = 'count' THEN line.quantity - item.quantity ELSE line.quantity END;
    IF document_kind = 'count' AND stock_delta = 0 THEN RAISE EXCEPTION 'Count matches recorded stock for %', item.name; END IF;
    line_total := CASE WHEN document_kind = 'count' THEN 0 ELSE round(line.quantity * line.unit_price_paisa)::bigint END;
    INSERT INTO public.inventory_lines(organization_id, document_id, item_id, item_name, item_unit, quantity, unit_price_paisa, total_paisa)
    VALUES (target_shop, document_key, item.id, item.name, item.unit, line.quantity, line.unit_price_paisa, line_total) RETURNING id INTO line_key;
    total := total + line_total;
    IF document_kind = 'sale' THEN
      IF item.kind = 'stock' THEN
        cogs := cogs - private.move_inventory(target_shop, line_key, item.id, -line.quantity, 0);
      ELSE
        FOR component IN SELECT item_id, quantity FROM public.inventory_components
          WHERE organization_id = target_shop AND service_id = item.id ORDER BY item_id
        LOOP
          cogs := cogs - private.move_inventory(target_shop, line_key, component.item_id, -line.quantity * component.quantity, 0);
        END LOOP;
      END IF;
    ELSE
      PERFORM private.move_inventory(target_shop, line_key, item.id, stock_delta,
        CASE WHEN document_kind = 'count' AND stock_delta > 0 THEN
          CASE WHEN item.quantity > 0 THEN round(stock_delta * item.value_paisa / item.quantity)::bigint
               ELSE round(stock_delta * line.unit_price_paisa)::bigint END
        ELSE line_total END);
    END IF;
  END LOOP;

  IF document_kind IN ('purchase', 'sale') AND (total <= 0 OR total < pay_now OR pay_now < 0
       OR (total > pay_now AND target_party IS NULL)
       OR (pay_now = 0 AND payload->>'account_id' IS NOT NULL)
       OR (pay_now > 0 AND payload->>'account_id' IS NULL)) THEN
    RAISE EXCEPTION 'Enter a positive total, choose an account for money paid, and name the contact for any unpaid amount';
  END IF;
  IF (document_kind NOT IN ('purchase', 'sale') AND (pay_now <> 0 OR target_due_date IS NOT NULL OR payload->>'account_id' IS NOT NULL))
     OR (target_due_date IS NOT NULL AND pay_now = total) THEN
    RAISE EXCEPTION 'Payment and due dates apply only to invoices and bills with the corresponding payment or balance';
  END IF;
  UPDATE public.inventory_documents SET total_paisa = total, cogs_paisa = cogs WHERE id = document_key;
  IF pay_now > 0 THEN
    PERFORM private.record_inventory_payment(target_shop, document_key, document_key, (payload->>'account_id')::uuid, document_date, pay_now);
  END IF;
  RETURN document_key;
END;
$$;

-- PostgREST exposes the invoker wrappers only. Private writers always verify the
-- caller, shop, and role before writing and have a fixed search path.
CREATE FUNCTION public.save_inventory_item(target_shop uuid, item_key uuid, item_kind text, item_name text, item_unit text, recipe jsonb)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.save_inventory_item(target_shop, item_key, item_kind, item_name, item_unit, recipe) $$;
CREATE FUNCTION public.save_inventory_party(target_shop uuid, party_key uuid, party_kind text, party_name text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.save_inventory_party(target_shop, party_key, party_kind, party_name) $$;
CREATE FUNCTION public.record_inventory_document(target_shop uuid, document_key uuid, payload jsonb)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.record_inventory_document(target_shop, document_key, payload) $$;
CREATE FUNCTION public.record_inventory_payment(target_shop uuid, payment_key uuid, target_document uuid, target_account uuid, paid_on date, paid_amount bigint)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.record_inventory_payment(target_shop, payment_key, target_document, target_account, paid_on, paid_amount) $$;

REVOKE ALL ON FUNCTION private.apply_account_delta(uuid, uuid, bigint, text, date, uuid, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
DO $$
DECLARE schema_name text;
DECLARE signature text;
BEGIN
  FOREACH schema_name IN ARRAY ARRAY['private', 'public'] LOOP
    FOREACH signature IN ARRAY ARRAY[
      'save_inventory_item(uuid, uuid, text, text, text, jsonb)',
      'save_inventory_party(uuid, uuid, text, text)',
      'record_inventory_document(uuid, uuid, jsonb)',
      'record_inventory_payment(uuid, uuid, uuid, uuid, date, bigint)'
    ] LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %I.%s FROM PUBLIC, anon, authenticated', schema_name, signature);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %I.%s TO authenticated', schema_name, signature);
    END LOOP;
  END LOOP;
END;
$$;

CREATE VIEW public.inventory_document_balances WITH (security_invoker = true) AS
SELECT d.organization_id, d.id, d.document_number, d.kind, d.business_date, d.due_date,
       d.party_id, d.reference, d.note, d.total_paisa, d.cogs_paisa,
       coalesce(p.paid_paisa, 0)::bigint AS paid_paisa,
       CASE WHEN d.kind IN ('sale', 'purchase')
            THEN d.total_paisa - coalesce(p.paid_paisa, 0)::bigint
            ELSE 0 END AS due_paisa
FROM public.inventory_documents d
LEFT JOIN LATERAL (
  SELECT sum(amount_paisa) AS paid_paisa FROM public.inventory_payments
  WHERE organization_id = d.organization_id AND document_id = d.id
) p ON true;
REVOKE ALL ON public.inventory_document_balances FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.inventory_document_balances TO authenticated;

COMMIT;
