BEGIN;

CREATE FUNCTION private.inventory_document_after_last_reversal()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.inventory_document_reversals
    WHERE organization_id = NEW.organization_id AND business_date > NEW.business_date
  ) THEN
    RAISE EXCEPTION 'The date precedes posted inventory activity. Use the latest inventory date or later';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.inventory_document_after_last_reversal() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER inventory_document_after_last_reversal BEFORE INSERT ON public.inventory_documents
FOR EACH ROW EXECUTE FUNCTION private.inventory_document_after_last_reversal();

CREATE FUNCTION private.reverse_inventory_document(target_shop uuid, reversal_key uuid, target_document uuid, reason text, expected_payment_revision bigint)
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
  IF NOT FOUND OR document.kind NOT IN ('sale', 'purchase') THEN RAISE EXCEPTION 'Choose a sale or bill from this shop'; END IF;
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

CREATE FUNCTION public.reverse_inventory_document(target_shop uuid, reversal_key uuid, target_document uuid, reason text, expected_payment_revision bigint)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.reverse_inventory_document(target_shop, reversal_key, target_document, reason, expected_payment_revision) $$;

REVOKE ALL ON FUNCTION private.reverse_inventory_document(uuid, uuid, uuid, text, bigint),
  public.reverse_inventory_document(uuid, uuid, uuid, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.reverse_inventory_document(uuid, uuid, uuid, text, bigint),
  public.reverse_inventory_document(uuid, uuid, uuid, text, bigint) TO authenticated;

COMMIT;
