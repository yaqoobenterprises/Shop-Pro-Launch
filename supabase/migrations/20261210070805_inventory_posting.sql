-- Inventory documents, their stock movements, and settlement post atomically.
-- These tables hold new records. Historical Cash Book entries carry no quantity or cost.
BEGIN;

CREATE TABLE public.inventory_items (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  kind text NOT NULL CHECK (kind IN ('stock', 'service')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 150),
  unit text NOT NULL CHECK (length(btrim(unit)) BETWEEN 1 AND 40),
  quantity numeric(18,4) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  value_paisa bigint NOT NULL DEFAULT 0 CHECK (value_paisa BETWEEN 0 AND 99999999999999),
  UNIQUE (organization_id, id),
  CHECK (quantity > 0 OR value_paisa = 0)
);

CREATE TABLE public.inventory_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  service_id uuid NOT NULL,
  item_id uuid NOT NULL,
  quantity numeric(18,4) NOT NULL CHECK (quantity > 0),
  UNIQUE (service_id, item_id),
  FOREIGN KEY (organization_id, service_id) REFERENCES public.inventory_items(organization_id, id),
  FOREIGN KEY (organization_id, item_id) REFERENCES public.inventory_items(organization_id, id),
  CHECK (service_id <> item_id)
);

CREATE TABLE public.inventory_parties (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  kind text NOT NULL CHECK (kind IN ('customer', 'vendor')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 150),
  UNIQUE (organization_id, id)
);

CREATE TABLE public.inventory_documents (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  document_number bigint GENERATED ALWAYS AS IDENTITY,
  kind text NOT NULL CHECK (kind IN ('opening', 'count', 'purchase', 'sale')),
  party_id uuid,
  business_date date NOT NULL,
  due_date date CHECK (due_date >= business_date),
  reference text CHECK (length(reference) <= 120),
  note text CHECK (length(note) <= 500),
  total_paisa bigint NOT NULL CHECK (total_paisa BETWEEN 0 AND 99999999999999),
  cogs_paisa bigint NOT NULL DEFAULT 0 CHECK (cogs_paisa BETWEEN 0 AND 99999999999999),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  request_data jsonb NOT NULL,
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, party_id) REFERENCES public.inventory_parties(organization_id, id)
);

CREATE TABLE public.inventory_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  document_id uuid NOT NULL,
  item_id uuid NOT NULL,
  item_name text NOT NULL,
  item_unit text NOT NULL,
  quantity numeric(18,4) NOT NULL CHECK (quantity >= 0),
  unit_price_paisa bigint NOT NULL CHECK (unit_price_paisa BETWEEN 0 AND 99999999999999),
  total_paisa bigint NOT NULL CHECK (total_paisa BETWEEN 0 AND 99999999999999),
  UNIQUE (organization_id, id),
  UNIQUE (document_id, item_id),
  FOREIGN KEY (organization_id, document_id) REFERENCES public.inventory_documents(organization_id, id),
  FOREIGN KEY (organization_id, item_id) REFERENCES public.inventory_items(organization_id, id)
);

CREATE TABLE public.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  line_id uuid NOT NULL,
  item_id uuid NOT NULL,
  quantity_change numeric(18,4) NOT NULL CHECK (quantity_change <> 0),
  value_change_paisa bigint NOT NULL CHECK (abs(value_change_paisa) <= 99999999999999),
  FOREIGN KEY (organization_id, line_id) REFERENCES public.inventory_lines(organization_id, id),
  FOREIGN KEY (organization_id, item_id) REFERENCES public.inventory_items(organization_id, id)
);

CREATE TABLE public.inventory_payments (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  document_id uuid NOT NULL,
  account_id uuid NOT NULL,
  business_date date NOT NULL,
  amount_paisa bigint NOT NULL CHECK (amount_paisa BETWEEN 1 AND 99999999999999),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, document_id) REFERENCES public.inventory_documents(organization_id, id),
  FOREIGN KEY (account_id, organization_id) REFERENCES public.payment_accounts(id, organization_id)
);

CREATE UNIQUE INDEX inventory_items_shop_name ON public.inventory_items (organization_id, lower(name));
CREATE UNIQUE INDEX inventory_parties_shop_name ON public.inventory_parties (organization_id, kind, lower(name));
CREATE INDEX inventory_documents_shop_date ON public.inventory_documents (organization_id, business_date DESC, document_number DESC);
CREATE INDEX inventory_documents_party ON public.inventory_documents (organization_id, party_id) WHERE party_id IS NOT NULL;
CREATE INDEX inventory_movements_item ON public.inventory_movements (organization_id, item_id);
CREATE INDEX inventory_movements_line ON public.inventory_movements (organization_id, line_id);
CREATE INDEX inventory_payments_document ON public.inventory_payments (organization_id, document_id);
CREATE INDEX inventory_payments_shop_date ON public.inventory_payments (organization_id, business_date DESC, id);

ALTER TABLE public.account_ledger_entries
  ADD COLUMN inventory_payment_id uuid,
  ADD CONSTRAINT account_ledger_entries_inventory_payment_key UNIQUE (inventory_payment_id),
  ADD CONSTRAINT account_ledger_entries_inventory_payment_fkey
    FOREIGN KEY (organization_id, inventory_payment_id) REFERENCES public.inventory_payments(organization_id, id),
  ADD CONSTRAINT account_ledger_entries_source_check
    CHECK (num_nonnulls(transaction_id, transfer_id, inventory_payment_id) <= 1),
  DROP CONSTRAINT account_ledger_entries_entry_type_check,
  ADD CONSTRAINT account_ledger_entries_entry_type_check CHECK (entry_type IN (
    'OPENING_BALANCE', 'INCOME', 'EXPENSE', 'CAPITAL', 'INVESTMENT', 'WITHDRAWAL',
    'ADJUSTMENT', 'TRANSFER_IN', 'TRANSFER_OUT', 'REVERSAL', 'INVENTORY_RECEIPT', 'INVENTORY_PAYMENT'
  )),
  ADD CONSTRAINT account_ledger_entries_inventory_type_check CHECK (
    (inventory_payment_id IS NOT NULL) = (entry_type IN ('INVENTORY_RECEIPT', 'INVENTORY_PAYMENT'))
  );

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'inventory_items', 'inventory_components', 'inventory_parties', 'inventory_documents',
    'inventory_lines', 'inventory_movements', 'inventory_payments'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', table_name);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', table_name);
    EXECUTE format(
      'CREATE POLICY inventory_read ON public.%I FOR SELECT TO authenticated USING (private.is_org_member(organization_id) AND (SELECT private.current_user_meets_mfa_requirement()))',
      table_name
    );
  END LOOP;
END;
$$;

-- All inventory mutations use the same shop lock. This serializes cost calculation
-- and settlement checks in a small shop without blocking ordinary Cash Book writes.
CREATE FUNCTION private.lock_inventory(target_shop uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE actor uuid := auth.uid();
BEGIN
  IF actor IS NULL OR NOT coalesce(private.get_org_role(target_shop) IN ('OWNER', 'MANAGER'), false) THEN
    RAISE EXCEPTION 'Inventory posting requires active owner or manager access' USING ERRCODE = '42501';
  END IF;
  IF NOT coalesce(private.current_user_meets_mfa_requirement(), false) THEN
    RAISE EXCEPTION 'Complete authenticator verification before posting inventory' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory:' || target_shop::text, 0));
  RETURN actor;
END;
$$;

CREATE FUNCTION private.inventory_today(target_shop uuid)
RETURNS date
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT (statement_timestamp() AT TIME ZONE coalesce(nullif(timezone, ''), 'Asia/Karachi'))::date
  FROM public.organizations WHERE id = target_shop
$$;

CREATE FUNCTION private.save_inventory_item(
  target_shop uuid, item_key uuid, item_kind text, item_name text, item_unit text, recipe jsonb
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE component record;
BEGIN
  PERFORM private.lock_inventory(target_shop);
  IF jsonb_typeof(recipe) IS DISTINCT FROM 'array' OR jsonb_array_length(recipe) > 50
     OR (item_kind = 'stock' AND jsonb_array_length(recipe) <> 0) THEN
    RAISE EXCEPTION 'Choose valid service materials';
  END IF;
  INSERT INTO public.inventory_items(id, organization_id, kind, name, unit)
  VALUES (item_key, target_shop, item_kind, btrim(item_name), btrim(item_unit))
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, unit = EXCLUDED.unit
  WHERE inventory_items.organization_id = target_shop AND inventory_items.kind = item_kind
    AND (inventory_items.unit = EXCLUDED.unit OR NOT EXISTS (
      SELECT 1 FROM public.inventory_lines l WHERE l.organization_id = target_shop AND l.item_id = item_key
      UNION ALL
      SELECT 1 FROM public.inventory_movements m WHERE m.organization_id = target_shop AND m.item_id = item_key
      UNION ALL
      SELECT 1 FROM public.inventory_components c WHERE c.organization_id = target_shop AND c.item_id = item_key
    ));
  IF NOT FOUND THEN RAISE EXCEPTION 'Item type and units used in inventory cannot be changed'; END IF;
  DELETE FROM public.inventory_components WHERE organization_id = target_shop AND service_id = item_key;
  FOR component IN SELECT * FROM jsonb_to_recordset(recipe) AS r(item_id uuid, quantity numeric)
  LOOP
    IF component.quantity IS NULL OR component.quantity <= 0
       OR component.quantity > 99999999999999 OR scale(trim_scale(component.quantity)) > 4
       OR NOT EXISTS (SELECT 1 FROM public.inventory_items
                      WHERE organization_id = target_shop AND id = component.item_id AND kind = 'stock') THEN
      RAISE EXCEPTION 'Use a stock item and a positive material quantity (up to four decimals)';
    END IF;
    INSERT INTO public.inventory_components(organization_id, service_id, item_id, quantity)
    VALUES (target_shop, item_key, component.item_id, component.quantity);
  END LOOP;
  RETURN item_key;
END;
$$;

CREATE FUNCTION private.save_inventory_party(target_shop uuid, party_key uuid, party_kind text, party_name text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM private.lock_inventory(target_shop);
  INSERT INTO public.inventory_parties(id, organization_id, kind, name)
  VALUES (party_key, target_shop, party_kind, btrim(party_name))
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name
  WHERE inventory_parties.organization_id = target_shop AND inventory_parties.kind = party_kind;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select a contact from this shop'; END IF;
  RETURN party_key;
END;
$$;

CREATE FUNCTION private.move_inventory(target_shop uuid, target_line uuid, target_item uuid, quantity_delta numeric, intake_value bigint)
RETURNS bigint
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE item public.inventory_items%ROWTYPE;
DECLARE value_delta bigint;
BEGIN
  IF quantity_delta = 0 THEN RETURN 0; END IF;
  IF scale(trim_scale(quantity_delta)) > 4 THEN
    RAISE EXCEPTION 'Material usage exceeds four decimal places. Use a smaller stock unit';
  END IF;
  SELECT * INTO item FROM public.inventory_items
   WHERE organization_id = target_shop AND id = target_item AND kind = 'stock' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose a stock item from this shop'; END IF;
  IF item.quantity + quantity_delta < 0 THEN
    RAISE EXCEPTION 'Insufficient stock for %', item.name;
  END IF;
  IF quantity_delta > 0 THEN
    value_delta := intake_value;
  ELSE
    -- Use the full remaining carrying value for the final issue, including rounding residuals.
    value_delta := round(item.value_paisa::numeric * quantity_delta / item.quantity)::bigint;
  END IF;
  UPDATE public.inventory_items
  SET quantity = quantity + quantity_delta, value_paisa = value_paisa + value_delta
  WHERE organization_id = target_shop AND id = target_item;
  INSERT INTO public.inventory_movements(organization_id, line_id, item_id, quantity_change, value_change_paisa)
  VALUES (target_shop, target_line, target_item, quantity_delta, value_delta);
  RETURN value_delta;
END;
$$;

REVOKE ALL ON FUNCTION private.lock_inventory(uuid), private.inventory_today(uuid),
  private.move_inventory(uuid, uuid, uuid, numeric, bigint) FROM PUBLIC, anon, authenticated;

COMMIT;
