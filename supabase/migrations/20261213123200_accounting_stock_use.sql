BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Keep the stored count kind readable by existing clients during a frontend rollback.
-- Stock use issues goods at the existing weighted average cost without creating a payment.
CREATE OR REPLACE FUNCTION private.record_inventory_document(target_shop uuid, document_key uuid, payload jsonb)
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
  IF document_kind IS NULL OR document_kind NOT IN ('opening', 'count', 'purchase', 'sale', 'use')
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
  IF document_kind IN ('count','use') AND nullif(btrim(payload->>'note'), '') IS NULL THEN
    RAISE EXCEPTION 'Enter a reason for the stock movement';
  END IF;

  INSERT INTO public.inventory_documents(id, organization_id, kind, business_date, due_date, party_id, reference,
                                         note, total_paisa, created_by, request_data)
  VALUES (document_key, target_shop, CASE WHEN document_kind='use' THEN 'count' ELSE document_kind END,
          document_date, target_due_date, target_party,
          nullif(btrim(payload->>'reference'), ''), nullif(btrim(payload->>'note'), ''), 0, actor, payload);
  FOR line IN SELECT * FROM jsonb_to_recordset(payload->'lines')
    AS r(item_id uuid, quantity numeric, unit_price_paisa numeric)
  LOOP
    IF document_kind = 'use' AND line.unit_price_paisa IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION 'Stock use is valued at recorded cost';
    END IF;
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
    line_total := CASE WHEN document_kind IN ('count','use') THEN 0 ELSE round(line.quantity * line.unit_price_paisa)::bigint END;
    INSERT INTO public.inventory_lines(organization_id, document_id, item_id, item_name, item_unit, quantity, unit_price_paisa, total_paisa)
    VALUES (target_shop, document_key, item.id, item.name, item.unit, line.quantity, line.unit_price_paisa, line_total) RETURNING id INTO line_key;
    total := total + line_total;
    IF document_kind = 'use' THEN
      cogs := cogs - private.move_inventory(target_shop, line_key, item.id, -line.quantity, 0);
    ELSIF document_kind = 'sale' THEN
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

CREATE OR REPLACE FUNCTION private.reverse_inventory_document(target_shop uuid, reversal_key uuid, target_document uuid, reason text, expected_payment_revision bigint)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := private.lock_inventory(target_shop);
DECLARE document public.inventory_documents%ROWTYPE;
DECLARE existing public.inventory_document_reversals%ROWTYPE;
DECLARE payment public.inventory_payments%ROWTYPE;
DECLARE reversed_on date := private.inventory_today(target_shop);
BEGIN
  reason := btrim(reason);
  IF reason IS NULL OR length(reason) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Enter a reversal reason'; END IF;
  SELECT * INTO existing FROM public.inventory_document_reversals WHERE id = reversal_key;
  IF FOUND THEN
    IF (existing.organization_id, existing.document_id, existing.reason, existing.payment_revision)
       IS DISTINCT FROM (target_shop, target_document, reason, expected_payment_revision) THEN
      RAISE EXCEPTION 'This reversal reference was already used';
    END IF;
    RETURN reversal_key;
  END IF;
  SELECT * INTO document FROM public.inventory_documents WHERE organization_id = target_shop AND id = target_document;
  IF NOT FOUND OR (
    document.kind NOT IN ('sale','purchase')
    AND (document.kind <> 'count' OR document.request_data->>'kind' IS DISTINCT FROM 'use')
  ) THEN RAISE EXCEPTION 'Choose a reversible stock document from this shop'; END IF;
  IF EXISTS (SELECT 1 FROM public.inventory_document_reversals WHERE organization_id = target_shop AND document_id = target_document) THEN
    RAISE EXCEPTION 'This document has already been reversed';
  END IF;
  IF expected_payment_revision IS DISTINCT FROM (
    SELECT payment_revision FROM public.inventory_document_balances WHERE organization_id = target_shop AND id = target_document
  ) THEN
    RAISE EXCEPTION 'Payments changed since this document was opened. Reopen it and review the reversal';
  END IF;
  IF document.business_date > reversed_on OR EXISTS (
    SELECT 1 FROM public.inventory_payments
    WHERE organization_id = target_shop AND document_id = target_document AND business_date > reversed_on
  ) THEN
    RAISE EXCEPTION 'The original document or payment date is after today';
  END IF;

  -- An exact reversal is valid only while this document's stock changes are
  -- the latest effective movements for all its items. Reversed documents
  -- cancel out and no longer participate in the moving-average sequence.
  IF EXISTS (
    SELECT 1 FROM public.inventory_lines original_line
    JOIN public.inventory_movements original_move ON original_move.organization_id = target_shop AND original_move.line_id = original_line.id
    JOIN public.inventory_movements later_move ON later_move.organization_id = target_shop AND later_move.item_id = original_move.item_id
    JOIN public.inventory_lines later_line ON later_line.organization_id = target_shop AND later_line.id = later_move.line_id
    JOIN public.inventory_documents later_doc ON later_doc.organization_id = target_shop AND later_doc.id = later_line.document_id
    WHERE original_line.organization_id = target_shop AND original_line.document_id = target_document
      AND later_doc.document_number > document.document_number
      AND NOT EXISTS (
        SELECT 1 FROM public.inventory_document_reversals
        WHERE organization_id = target_shop AND document_id = later_doc.id
      )
  ) THEN
    RAISE EXCEPTION 'Later inventory activity uses stock from this document. Reverse those entries first if they were recorded in error';
  END IF;

  INSERT INTO public.inventory_document_reversals (id, organization_id, document_id, business_date, reason, payment_revision, created_by)
  VALUES (reversal_key, target_shop, target_document, reversed_on, reason, expected_payment_revision, actor);

  WITH reversed_movements AS (
    INSERT INTO public.inventory_movements (
      organization_id, line_id, item_id, quantity_change, value_change_paisa,
      reverses_movement_id, document_reversal_id
    )
    SELECT target_shop, m.line_id, m.item_id, -m.quantity_change, -m.value_change_paisa, m.id, reversal_key
    FROM public.inventory_movements m
    JOIN public.inventory_lines l ON l.organization_id = target_shop AND l.id = m.line_id
    WHERE m.organization_id = target_shop AND l.document_id = target_document AND m.reverses_movement_id IS NULL
    RETURNING item_id, quantity_change, value_change_paisa
  ), totals AS (
    SELECT item_id, sum(quantity_change) AS quantity, sum(value_change_paisa) AS value_paisa
    FROM reversed_movements GROUP BY item_id
  )
  UPDATE public.inventory_items item
  SET quantity = item.quantity + totals.quantity, value_paisa = item.value_paisa + totals.value_paisa
  FROM totals WHERE item.organization_id = target_shop AND item.id = totals.item_id;

  -- Take any account locks in the same order used by Cash Book transfers.
  PERFORM id FROM public.payment_accounts
  WHERE organization_id = target_shop AND id IN (
    SELECT account_id FROM public.inventory_payments WHERE organization_id = target_shop AND document_id = target_document
  ) ORDER BY id FOR UPDATE;
  FOR payment IN
    SELECT p.* FROM public.inventory_payments p
    WHERE p.organization_id = target_shop AND p.document_id = target_document
      AND p.reverses_payment_id IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.inventory_payments r WHERE r.organization_id = target_shop AND r.reverses_payment_id = p.id
      )
    ORDER BY p.account_id, p.created_at, p.id
  LOOP
    PERFORM private.post_inventory_payment_reversal(payment, gen_random_uuid(), reason, reversed_on, actor, reversal_key);
  END LOOP;
  RETURN reversal_key;
END;
$$;

CREATE OR REPLACE VIEW public.inventory_document_balances WITH (security_invoker = true) AS
SELECT d.organization_id, d.id, d.document_number, d.kind, d.business_date, d.due_date,
       d.party_id, d.reference, d.note, d.total_paisa, d.cogs_paisa,
       coalesce(p.paid_paisa, 0)::bigint AS paid_paisa,
       CASE WHEN d.kind IN ('sale', 'purchase') AND r.id IS NULL
            THEN d.total_paisa - coalesce(p.paid_paisa, 0)::bigint - credit.applied
            ELSE 0 END AS due_paisa,
       r.id AS reversal_id, r.business_date AS reversed_on, r.reason AS reversal_reason, p.payment_revision,
       credit.applied AS advance_applied_paisa,
       d.kind='count' AND d.request_data->>'kind'='use' AS stock_use
FROM public.inventory_documents d
LEFT JOIN public.inventory_document_reversals r ON r.organization_id = d.organization_id AND r.document_id = d.id
LEFT JOIN LATERAL (
  SELECT sum(CASE WHEN reverses_payment_id IS NULL THEN amount_paisa ELSE -amount_paisa END) AS paid_paisa,
         count(*) AS payment_revision
  FROM public.inventory_payments
  WHERE organization_id = d.organization_id AND document_id = d.id
) p ON true
CROSS JOIN LATERAL (SELECT private.inventory_credit_applied(d.organization_id,d.id) AS applied) credit;

NOTIFY pgrst, 'reload schema';
COMMIT;
