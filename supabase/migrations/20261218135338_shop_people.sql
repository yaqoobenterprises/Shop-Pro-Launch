-- One person can carry independent receivable and payable roles. Keep every existing party ID.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.inventory_parties IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE private.shop_people (
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 150),
  phone text NOT NULL DEFAULT '' CHECK(length(phone)<=40),
  notes text NOT NULL DEFAULT '' CHECK(length(notes)<=500),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  PRIMARY KEY(organization_id,id)
);
INSERT INTO private.shop_people(organization_id,id,name,phone,notes,active)
SELECT organization_id,id,name,phone,notes,active FROM public.inventory_parties;
ALTER TABLE public.inventory_parties ADD COLUMN person_id uuid;
UPDATE public.inventory_parties SET person_id=id;
ALTER TABLE public.inventory_parties
  ALTER COLUMN person_id SET NOT NULL,
  ADD FOREIGN KEY(organization_id,person_id) REFERENCES private.shop_people(organization_id,id),
  ADD UNIQUE(organization_id,person_id,kind);
-- People with the same name remain separate until the owner identifies them explicitly.
DROP INDEX public.inventory_parties_shop_name;
CREATE INDEX shop_people_page ON private.shop_people(organization_id,active,lower(name),id);
REVOKE ALL ON private.shop_people FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.attach_shop_person() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE person private.shop_people;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.person_id IS DISTINCT FROM OLD.person_id OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
      OR NEW.kind IS DISTINCT FROM OLD.kind THEN
      RAISE EXCEPTION 'The linked person and account type cannot be changed directly';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.person_id IS NULL THEN
    -- Legacy upserts still address the original party ID.
    SELECT c.person_id INTO NEW.person_id FROM public.inventory_parties c
    WHERE c.organization_id=NEW.organization_id AND c.id=NEW.id;
    IF NEW.person_id IS NULL THEN
      INSERT INTO private.shop_people(organization_id,id,name,phone,notes,active)
      VALUES(NEW.organization_id,NEW.id,NEW.name,NEW.phone,NEW.notes,NEW.active)
      RETURNING id INTO NEW.person_id;
    END IF;
    RETURN NEW;
  END IF;
  SELECT * INTO person FROM private.shop_people p
    WHERE p.organization_id=NEW.organization_id AND p.id=NEW.person_id;
  IF NOT FOUND OR NOT person.active THEN RAISE EXCEPTION 'Select an active person in this shop'; END IF;
  NEW.name:=person.name; NEW.phone:=person.phone; NEW.notes:=person.notes;
  RETURN NEW;
END;
$$;
CREATE TRIGGER attach_shop_person BEFORE INSERT OR UPDATE ON public.inventory_parties
FOR EACH ROW EXECUTE FUNCTION private.attach_shop_person();

CREATE FUNCTION private.sync_shop_person() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF (NEW.name,NEW.phone,NEW.notes) IS DISTINCT FROM (OLD.name,OLD.phone,OLD.notes) THEN
    UPDATE private.shop_people SET name=NEW.name,phone=NEW.phone,notes=NEW.notes,version=version+1
    WHERE organization_id=NEW.organization_id AND id=NEW.person_id
      AND (name,phone,notes) IS DISTINCT FROM (NEW.name,NEW.phone,NEW.notes);
    IF FOUND THEN
      UPDATE public.inventory_parties SET name=NEW.name,phone=NEW.phone,notes=NEW.notes,version=version+1
      WHERE organization_id=NEW.organization_id AND person_id=NEW.person_id AND id<>NEW.id
        AND (name,phone,notes) IS DISTINCT FROM (NEW.name,NEW.phone,NEW.notes);
    END IF;
  END IF;
  IF NEW.active IS DISTINCT FROM OLD.active THEN
    UPDATE private.shop_people p SET active=state.active,version=p.version+1
    FROM (SELECT bool_or(c.active) AS active FROM public.inventory_parties c
      WHERE c.organization_id=NEW.organization_id AND c.person_id=NEW.person_id) state
    WHERE p.organization_id=NEW.organization_id AND p.id=NEW.person_id AND p.active IS DISTINCT FROM state.active;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER sync_shop_person AFTER UPDATE ON public.inventory_parties
FOR EACH ROW EXECUTE FUNCTION private.sync_shop_person();
REVOKE ALL ON FUNCTION private.attach_shop_person(),private.sync_shop_person() FROM PUBLIC,anon,authenticated;

-- Changes to a person without a role must also invalidate paginated reads.
CREATE TRIGGER cashbook_read_insert AFTER INSERT ON private.shop_people
  REFERENCING NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION private.bump_cashbook_read_revision();
CREATE TRIGGER cashbook_read_update AFTER UPDATE ON private.shop_people
  REFERENCING OLD TABLE AS changed_old NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION private.bump_cashbook_read_revision();

CREATE FUNCTION private.shop_person_json(p private.shop_people) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('id',p.id,'name',p.name,'phone',p.phone,'notes',p.notes,
    'active',p.active,'version',p.version,
    'receivable',(SELECT private.party_contact_json(c) FROM public.inventory_parties c
      WHERE c.organization_id=p.organization_id AND c.person_id=p.id AND c.kind='customer'),
    'payable',(SELECT private.party_contact_json(c) FROM public.inventory_parties c
      WHERE c.organization_id=p.organization_id AND c.person_id=p.id AND c.kind='vendor'))
$$;
REVOKE ALL ON FUNCTION private.shop_person_json(private.shop_people) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.people_read(p_query jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE shop uuid:=private.selected_cashbook_shop(); person private.shop_people;
  term text; state text; revision text; answer jsonb; more boolean; cursor jsonb;
BEGIN
  IF shop IS NULL OR private.party_role(shop) IS NULL THEN
    RAISE EXCEPTION 'Active verified owner or manager access required' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(p_query) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid people query' USING ERRCODE='22023'; END IF;
  revision:=private.cashbook_revision();
  IF p_query ? 'revision' AND p_query->>'revision' IS DISTINCT FROM revision THEN
    RAISE EXCEPTION 'People changed. Refresh before loading more' USING ERRCODE='PT409';
  END IF;
  IF p_query ? 'personId' THEN
    SELECT * INTO person FROM private.shop_people p WHERE p.organization_id=shop AND p.id=coalesce(
      (SELECT c.person_id FROM public.inventory_parties c WHERE c.organization_id=shop AND c.id=(p_query->>'personId')::uuid),
      (p_query->>'personId')::uuid);
    IF NOT FOUND THEN RAISE EXCEPTION 'Person not found'; END IF;
    RETURN jsonb_build_object('organizationId',shop,'revision',revision,'person',private.shop_person_json(person));
  END IF;
  term:=lower(btrim(coalesce(p_query->>'search','')));
  state:=coalesce(p_query->>'state','active');
  IF length(term)>150 OR state NOT IN ('active','archived','all')
    OR (p_query ? 'after' AND (NOT(p_query ? 'revision') OR p_query->'after'->>'name' IS NULL
      OR p_query->'after'->>'id' IS NULL)) THEN RAISE EXCEPTION 'Invalid people filters' USING ERRCODE='22023'; END IF;
  WITH page AS (
    SELECT p AS person,row_number() OVER(ORDER BY lower(p.name),p.id) AS position
    FROM private.shop_people p WHERE p.organization_id=shop
      AND (state='all' OR p.active=(state='active'))
      AND (term='' OR strpos(lower(p.name),term)>0 OR strpos(lower(p.phone),term)>0)
      AND (NOT(p_query ? 'after') OR (lower(p.name),p.id)>
        (p_query->'after'->>'name',(p_query->'after'->>'id')::uuid))
    ORDER BY lower(p.name),p.id LIMIT 51
  )
  SELECT coalesce(jsonb_agg(private.shop_person_json(p.person) ORDER BY position) FILTER(WHERE position<=50),'[]'),
    count(*)>50 INTO answer,more FROM page p;
  IF more THEN cursor:=jsonb_build_object('name',lower(answer->49->>'name'),'id',answer->49->>'id'); END IF;
  RETURN jsonb_build_object('organizationId',shop,'revision',revision,'people',answer,'hasMore',more,'cursor',cursor);
END;
$$;

CREATE FUNCTION private.people_write(p_operation uuid,p_action text,p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE shop uuid:=private.selected_cashbook_shop(); actor uuid:=auth.uid(); person private.shop_people;
  contact public.inventory_parties; saved public.party_operations; role_kind text; payload jsonb; answer jsonb;
  intent jsonb:=jsonb_build_object('workspace','people','action',p_action,'data',p_data);
BEGIN
  IF shop IS NULL THEN RAISE EXCEPTION 'Active verified owner or manager access required' USING ERRCODE='42501'; END IF;
  PERFORM private.lock_inventory(shop);
  IF p_operation IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object'
    OR p_action IS NULL OR p_action NOT IN ('CREATE','EDIT','ARCHIVE','RESTORE',
      'SALE','RECEIVE','LEND','BILL','PAY','BORROW','VOID_DOCUMENT','VOID_PAYMENT') THEN
    RAISE EXCEPTION 'Invalid person operation' USING ERRCODE='22023';
  END IF;
  SELECT * INTO saved FROM public.party_operations WHERE organization_id=shop AND operation=p_operation;

  IF p_action IN ('SALE','RECEIVE','LEND','BILL','PAY','BORROW','VOID_DOCUMENT','VOID_PAYMENT') THEN
    SELECT * INTO person FROM private.shop_people p WHERE p.organization_id=shop AND p.id=(p_data->>'personId')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Person not found'; END IF;
    role_kind:=CASE WHEN p_action IN ('SALE','RECEIVE','LEND') THEN 'customer'
      WHEN p_action IN ('BILL','PAY','BORROW') THEN 'vendor' ELSE p_data->>'side' END;
    IF role_kind IS NULL OR role_kind NOT IN ('customer','vendor') THEN
      RAISE EXCEPTION 'Choose the receivable or payable account';
    END IF;
    SELECT * INTO contact FROM public.inventory_parties c
      WHERE c.organization_id=shop AND c.person_id=person.id AND c.kind=role_kind;
    IF saved.operation IS NULL THEN
      IF NOT person.active THEN RAISE EXCEPTION 'Restore this person before posting'; END IF;
      IF contact.id IS NULL THEN
        IF p_action IN ('VOID_DOCUMENT','VOID_PAYMENT') THEN RAISE EXCEPTION 'Account not found for this person'; END IF;
        INSERT INTO public.inventory_parties(id,organization_id,kind,name,person_id)
        VALUES(gen_random_uuid(),shop,role_kind,person.name,person.id) RETURNING * INTO contact;
      ELSIF NOT contact.active THEN
        UPDATE public.inventory_parties SET active=true,version=version+1
        WHERE organization_id=shop AND id=contact.id RETURNING * INTO contact;
      END IF;
    END IF;
    IF contact.id IS NULL THEN RAISE EXCEPTION 'This posting reference was already used with different details' USING ERRCODE='22023'; END IF;
    -- Never accept an arbitrary role ID from the caller. Reuse the existing operation key,
    -- authorization, atomic cash posting, allocations, corrections and durable response.
    payload:=p_data-'personId'-'side'-'customerId'-'supplierId';
    IF role_kind='customer' THEN
      answer:=private.customer_credit_write(p_operation,p_action,payload||jsonb_build_object('customerId',contact.id));
    ELSE
      answer:=private.supplier_credit_write(p_operation,p_action,payload||jsonb_build_object('supplierId',contact.id));
    END IF;
    RETURN answer||jsonb_build_object('personId',person.id);
  END IF;

  IF saved.operation IS NOT NULL THEN
    IF saved.actor IS DISTINCT FROM actor OR saved.intent IS DISTINCT FROM intent THEN
      RAISE EXCEPTION 'This posting reference was already used with different details' USING ERRCODE='22023';
    END IF;
    RETURN saved.result;
  END IF;
  IF p_action IN ('CREATE','EDIT') AND
    (coalesce(length(btrim(p_data->>'name')),0) NOT BETWEEN 1 AND 150
      OR length(coalesce(p_data->>'phone',''))>40 OR length(coalesce(p_data->>'notes',''))>500) THEN
    RAISE EXCEPTION 'Enter a person name of 1 to 150 characters, phone up to 40 and notes up to 500';
  END IF;
  IF p_action='CREATE' THEN
    INSERT INTO private.shop_people(organization_id,name,phone,notes)
    VALUES(shop,btrim(p_data->>'name'),btrim(coalesce(p_data->>'phone','')),coalesce(p_data->>'notes',''))
    RETURNING * INTO person;
  ELSE
    SELECT * INTO person FROM private.shop_people p WHERE p.organization_id=shop AND p.id=(p_data->>'personId')::uuid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Person not found'; END IF;
    IF (p_data->>'version')::integer IS DISTINCT FROM person.version THEN
      RAISE EXCEPTION 'This person changed. Refresh before saving' USING ERRCODE='PT409';
    END IF;
    IF p_action='EDIT' THEN
      UPDATE private.shop_people SET name=btrim(p_data->>'name'),phone=btrim(coalesce(p_data->>'phone','')),
        notes=coalesce(p_data->>'notes',''),version=version+1
      WHERE organization_id=shop AND id=person.id RETURNING * INTO person;
      UPDATE public.inventory_parties SET name=person.name,phone=person.phone,notes=person.notes,version=version+1
      WHERE organization_id=shop AND person_id=person.id AND (name,phone,notes) IS DISTINCT FROM (person.name,person.phone,person.notes);
    ELSE
      IF p_action='ARCHIVE' AND EXISTS (
        SELECT 1 FROM public.inventory_parties c CROSS JOIN LATERAL (SELECT private.party_contact_json(c) AS data) balance
        WHERE c.organization_id=shop AND c.person_id=person.id
          AND (balance.data->>'dueMinor'<>'0' OR balance.data->>'advanceMinor'<>'0')
      ) THEN RAISE EXCEPTION 'Clear the outstanding balance and advance before archiving'; END IF;
      UPDATE private.shop_people SET active=(p_action='RESTORE'),version=version+1
      WHERE organization_id=shop AND id=person.id RETURNING * INTO person;
      UPDATE public.inventory_parties SET active=person.active,version=version+1
      WHERE organization_id=shop AND person_id=person.id AND active IS DISTINCT FROM person.active;
    END IF;
  END IF;
  answer:=jsonb_build_object('organizationId',shop,'operation',p_operation,'person',private.shop_person_json(person));
  INSERT INTO public.party_operations(organization_id,operation,actor,intent,result)
  VALUES(shop,p_operation,actor,intent,answer);
  RETURN answer;
END;
$$;

CREATE FUNCTION public.people_read(p_query jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT private.people_read(p_query) $$;
CREATE FUNCTION public.people_write(p_operation uuid,p_action text,p_data jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.people_write(p_operation,p_action,p_data) $$;
REVOKE ALL ON FUNCTION private.people_read(jsonb),public.people_read(jsonb),
  private.people_write(uuid,text,jsonb),public.people_write(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.people_read(jsonb),public.people_read(jsonb),
  private.people_write(uuid,text,jsonb),public.people_write(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
