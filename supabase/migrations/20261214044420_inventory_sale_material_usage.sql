BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Actual quantities replace the service preset for this line. They do not add to it.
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
    AS r(item_id uuid, quantity numeric, unit_price_paisa numeric, materials_used jsonb)
  LOOP
    IF document_kind = 'use' AND line.unit_price_paisa IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION 'Stock use is valued at recorded cost';
    END IF;
    SELECT * INTO item FROM public.inventory_items WHERE organization_id = target_shop AND id = line.item_id;
    IF NOT FOUND OR (item.kind <> 'stock' AND document_kind <> 'sale') THEN
      RAISE EXCEPTION 'Choose an eligible item from this shop';
    END IF;
    IF line.materials_used IS NOT NULL AND (document_kind <> 'sale' OR item.kind <> 'service') THEN
      RAISE EXCEPTION 'Actual materials can only be entered for a service sale';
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
        IF line.materials_used IS NOT NULL THEN
          IF jsonb_typeof(line.materials_used) <> 'array' THEN
            RAISE EXCEPTION 'Enter a list of actual materials used';
          END IF;
          IF jsonb_array_length(line.materials_used) NOT BETWEEN 1 AND 50 THEN
            RAISE EXCEPTION 'Enter between one and 50 actual materials';
          END IF;
          IF EXISTS (
            SELECT 1
            FROM jsonb_to_recordset(line.materials_used) AS material(item_id uuid, quantity numeric)
            GROUP BY material.item_id
            HAVING material.item_id IS NULL OR count(*) > 1
              OR bool_or(material.quantity IS NULL OR material.quantity <= 0
                         OR material.quantity > 99999999999999 OR scale(trim_scale(material.quantity)) > 4)
          ) THEN
            RAISE EXCEPTION 'Choose each actual material once and enter a positive quantity with up to four decimals';
          END IF;
        END IF;
        FOR component IN
          SELECT actual.item_id, actual.quantity
          FROM jsonb_to_recordset(coalesce(line.materials_used, '[]'::jsonb)) AS actual(item_id uuid, quantity numeric)
          UNION ALL
          SELECT preset.item_id, line.quantity * preset.quantity
          FROM public.inventory_components preset
          WHERE line.materials_used IS NULL AND preset.organization_id = target_shop AND preset.service_id = item.id
          ORDER BY item_id
        LOOP
          cogs := cogs - private.move_inventory(target_shop, line_key, component.item_id, -component.quantity, 0);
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

-- The new client uses this endpoint for actual usage so an older database
-- cannot accept the sale while ignoring its material quantities.
CREATE FUNCTION public.record_inventory_sale_with_materials(target_shop uuid, document_key uuid, payload jsonb)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.record_inventory_document(target_shop, document_key, payload) $$;

REVOKE ALL ON FUNCTION public.record_inventory_sale_with_materials(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_inventory_sale_with_materials(uuid, uuid, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
