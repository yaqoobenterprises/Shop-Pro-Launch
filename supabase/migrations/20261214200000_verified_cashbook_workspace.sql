SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.get_org_role(target_org uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.role::text FROM public.organization_members m
  JOIN public.profiles p ON p.id=m.user_id
  WHERE m.user_id=(SELECT auth.uid()) AND m.organization_id=target_org
    AND m.is_active IS TRUE AND p.is_active IS TRUE
$$;

CREATE OR REPLACE FUNCTION private.get_auth_user_org_ids()
RETURNS TABLE(org_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.organization_id FROM public.organization_members m JOIN public.profiles p ON p.id=m.user_id
  WHERE m.user_id=(SELECT auth.uid()) AND m.is_active IS TRUE AND p.is_active IS TRUE
$$;

CREATE OR REPLACE FUNCTION private.is_org_member(target_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT private.get_org_role(target_org) IS NOT NULL
$$;

CREATE FUNCTION private.selected_cashbook_shop()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.organization_id FROM public.profiles p
  JOIN public.organization_members m ON m.user_id=p.id AND m.organization_id=p.organization_id
  WHERE p.id=(SELECT auth.uid()) AND p.is_active IS TRUE AND m.is_active IS TRUE
$$;
REVOKE ALL ON FUNCTION private.selected_cashbook_shop() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.selected_cashbook_shop() TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.get_auth_org_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.selected_cashbook_shop()
$$;

CREATE OR REPLACE FUNCTION public.is_active_shop_member()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.selected_cashbook_shop() IS NOT NULL
$$;

CREATE FUNCTION public.cashbook_workspace()
RETURNS TABLE(organization_id uuid,organization_role text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT id,private.get_org_role(id) FROM (SELECT private.selected_cashbook_shop() AS id) shop
  WHERE id IS NOT NULL AND (SELECT private.current_user_meets_mfa_requirement())
$$;
REVOKE ALL ON FUNCTION public.cashbook_workspace() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cashbook_workspace() TO authenticated;

CREATE OR REPLACE FUNCTION private.ensure_my_profile()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF private.selected_cashbook_shop() IS NULL OR NOT coalesce(private.current_user_meets_mfa_requirement(),false) THEN
    RAISE EXCEPTION 'An active verified shop membership is required' USING ERRCODE='42501';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.ensure_my_profile_for_user(target_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE shop uuid;
BEGIN
  SELECT p.organization_id INTO shop FROM public.profiles p JOIN public.organization_members m
    ON m.user_id=p.id AND m.organization_id=p.organization_id
  WHERE p.id=target_user_id AND p.is_active AND m.is_active AND m.role='OWNER';
  IF shop IS NULL THEN RAISE EXCEPTION 'Existing active owner membership is required' USING ERRCODE='42501'; END IF;
  PERFORM public.seed_shop_defaults(shop);
END $$;
REVOKE ALL ON FUNCTION public.ensure_my_profile_for_user(uuid) FROM PUBLIC,anon,authenticated;

ALTER POLICY "Members can update transactions" ON public.transactions
  USING (organization_id=(SELECT public.get_auth_org_id()) AND private.get_org_role(organization_id) IN ('OWNER','MANAGER'))
  WITH CHECK (organization_id=(SELECT public.get_auth_org_id()) AND private.get_org_role(organization_id) IN ('OWNER','MANAGER'));

CREATE FUNCTION private.guard_cashbook_profile_activity()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user='authenticated' AND NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    RAISE EXCEPTION 'Only administrators can change profile activity' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.guard_cashbook_profile_activity() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_cashbook_profile_activity BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION private.guard_cashbook_profile_activity();

CREATE OR REPLACE FUNCTION private.guard_organization_regional_settings()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF (NEW.currency,NEW.currency_symbol,NEW.country,NEW.timezone)
     IS DISTINCT FROM (OLD.currency,OLD.currency_symbol,OLD.country,OLD.timezone) THEN
    IF private.get_org_role(NEW.id) IS DISTINCT FROM 'OWNER' THEN
      RAISE EXCEPTION 'Only an OWNER can modify organization regional settings' USING ERRCODE='42501';
    END IF;
    IF NEW.currency IS DISTINCT FROM OLD.currency AND (
      EXISTS (SELECT 1 FROM public.transactions WHERE organization_id=NEW.id) OR
      EXISTS (SELECT 1 FROM public.account_ledger_entries WHERE organization_id=NEW.id)
    ) THEN
      RAISE EXCEPTION 'currency is locked once entries exist';
    END IF;
  END IF;
  RETURN NEW;
END $$;
