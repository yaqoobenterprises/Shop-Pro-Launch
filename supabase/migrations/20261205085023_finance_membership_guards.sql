-- Serialize membership administration with postings and prevent the last owner being lost.
ALTER TABLE public.organization_members ADD COLUMN IF NOT EXISTS access_version INTEGER NOT NULL DEFAULT 1;
CREATE FUNCTION private.finance_membership_guard()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE shop UUID; before_owner BOOLEAN; loses_owner BOOLEAN;
BEGIN
  shop:=CASE WHEN TG_OP='DELETE' THEN OLD.organization_id ELSE NEW.organization_id END;
  PERFORM 1 FROM public.organizations WHERE id=shop FOR UPDATE;
  IF current_setting('role',true)='authenticated' OR auth.jwt()->>'role'='authenticated' THEN
    PERFORM private.finance_actor(shop,'OWNER');
  END IF;
  IF TG_OP='UPDATE' AND (NEW.organization_id<>OLD.organization_id OR NEW.user_id<>OLD.user_id) THEN
    RAISE EXCEPTION 'Membership identity cannot be moved; issue a separate invitation'; END IF;
  IF TG_OP='UPDATE' THEN NEW.access_version:=OLD.access_version+1;
  ELSIF TG_OP='INSERT' THEN NEW.access_version:=1; END IF;
  before_owner:=TG_OP<>'INSERT' AND OLD.role='OWNER' AND OLD.is_active IS TRUE;
  IF TG_OP='DELETE' THEN loses_owner:=true;
  ELSE loses_owner:=NEW.role IS DISTINCT FROM 'OWNER' OR NEW.is_active IS DISTINCT FROM TRUE; END IF;
  IF before_owner AND loses_owner AND NOT EXISTS(SELECT 1 FROM public.organization_members m
    WHERE m.organization_id=shop AND m.user_id<>OLD.user_id AND m.role='OWNER' AND m.is_active) THEN
    RAISE EXCEPTION 'Keep at least one active owner in this shop'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;
CREATE TRIGGER finance_membership_guard BEFORE INSERT OR UPDATE OR DELETE ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION private.finance_membership_guard();
REVOKE ALL ON FUNCTION private.finance_membership_guard() FROM PUBLIC,anon,authenticated;
REVOKE DELETE ON public.organizations FROM authenticated;
