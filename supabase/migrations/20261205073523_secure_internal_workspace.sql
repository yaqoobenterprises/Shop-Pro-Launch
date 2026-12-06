-- Reviewed locally only. No organizations, memberships, money or historical data are reassigned.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Column REVOKEs cannot restrict a surviving table-level grant.
REVOKE UPDATE ON public.payment_accounts FROM authenticated;
GRANT UPDATE (name,is_active,is_default) ON public.payment_accounts TO authenticated;
REVOKE INSERT ON public.payment_accounts FROM authenticated;
GRANT INSERT (id,organization_id,name,type,opening_balance,is_active,is_default)
  ON public.payment_accounts TO authenticated;
REVOKE INSERT,UPDATE,DELETE ON public.shop_members FROM authenticated;
REVOKE UPDATE ON public.profiles FROM authenticated;
GRANT UPDATE (full_name,avatar_url) ON public.profiles TO authenticated;

-- A new Auth identity is not an invitation and must never create an OWNER/shop.
CREATE OR REPLACE FUNCTION public.handle_new_user_registration()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN RETURN NEW; END;
$$;

CREATE OR REPLACE FUNCTION public.sync_profile_shop_membership()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE canonical_role TEXT;
BEGIN
  SELECT membership.role::TEXT INTO canonical_role FROM public.organization_members membership
  WHERE membership.user_id=NEW.id AND membership.organization_id=NEW.organization_id AND membership.is_active;
  IF canonical_role IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.shop_members(user_id,organization_id,full_name,email,role)
  VALUES(NEW.id,NEW.organization_id,NEW.full_name,NEW.email,canonical_role)
  ON CONFLICT(user_id) DO UPDATE SET full_name=EXCLUDED.full_name,email=EXCLUDED.email,
    organization_id=EXCLUDED.organization_id,role=EXCLUDED.role;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.ensure_my_profile()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor UUID := auth.uid();
BEGIN
  IF actor IS NULL OR NOT private.current_user_meets_mfa_requirement() THEN
    RAISE EXCEPTION 'Verified authentication required';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.profiles p JOIN public.organization_members m
    ON m.organization_id=p.organization_id AND m.user_id=p.id
    JOIN auth.users u ON u.id=p.id WHERE p.id=actor AND m.is_active) THEN
    RAISE EXCEPTION 'An active invitation and membership are required';
  END IF;
  INSERT INTO public.shop_members(user_id,organization_id,full_name,email,role)
  SELECT p.id,p.organization_id,p.full_name,p.email,m.role::TEXT
  FROM public.profiles p JOIN public.organization_members m ON m.user_id=p.id
    AND m.organization_id=p.organization_id WHERE p.id=actor AND m.is_active
  ON CONFLICT(user_id) DO UPDATE SET organization_id=EXCLUDED.organization_id,
    full_name=EXCLUDED.full_name,email=EXCLUDED.email,role=EXCLUDED.role;
END;
$$;
REVOKE ALL ON FUNCTION private.ensure_my_profile() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.ensure_my_profile() TO authenticated,service_role;

ALTER POLICY "Members can update transactions" ON public.transactions
  USING (organization_id=public.get_auth_org_id() AND private.get_org_role(organization_id) IN ('OWNER','MANAGER'))
  WITH CHECK (organization_id=public.get_auth_org_id() AND private.get_org_role(organization_id) IN ('OWNER','MANAGER'));

-- Protect original financial identity; legacy amount corrections still create reversal movements.
CREATE FUNCTION private.protect_legacy_transaction_identity()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF ROW(NEW.id,NEW.organization_id,NEW.account_id,NEW.type,NEW.adjustment_dir,NEW.business_date,
      NEW.idempotency_key,NEW.created_by,NEW.created_at,NEW.device_entry_time,NEW.raw_text)
    IS DISTINCT FROM ROW(OLD.id,OLD.organization_id,OLD.account_id,OLD.type,OLD.adjustment_dir,OLD.business_date,
      OLD.idempotency_key,OLD.created_by,OLD.created_at,OLD.device_entry_time,OLD.raw_text) THEN
    RAISE EXCEPTION 'Original entry identity cannot be edited; void and record a corrected entry';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_protect_legacy_transaction_identity BEFORE UPDATE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION private.protect_legacy_transaction_identity();

CREATE OR REPLACE FUNCTION private.protect_account_transfer()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE shop_today DATE;
BEGIN
  IF NEW.from_account_id=NEW.to_account_id OR NEW.amount<=0 THEN RAISE EXCEPTION 'Invalid transfer'; END IF;
  IF TG_OP='INSERT' THEN
    SELECT (CURRENT_TIMESTAMP AT TIME ZONE o.timezone)::DATE INTO shop_today
      FROM public.organizations o WHERE o.id=NEW.organization_id;
    NEW.date := COALESCE(NEW.date,shop_today);
    IF NEW.date IS NULL OR NEW.date>shop_today THEN RAISE EXCEPTION 'Invalid transfer business date'; END IF;
    NEW.account_posted := TRUE;
    IF auth.uid() IS NOT NULL THEN NEW.created_by := auth.uid()::TEXT; END IF;
  ELSE
    IF ROW(NEW.id,NEW.organization_id,NEW.from_account_id,NEW.to_account_id,NEW.amount,NEW.date,NEW.created_by)
      IS DISTINCT FROM ROW(OLD.id,OLD.organization_id,OLD.from_account_id,OLD.to_account_id,OLD.amount,OLD.date,OLD.created_by) THEN
      RAISE EXCEPTION 'Posted transfer identity cannot be edited';
    END IF;
    NEW.account_posted := OLD.account_posted;
    IF NEW.status='VOIDED' THEN
      IF NULLIF(BTRIM(NEW.void_reason),'') IS NULL THEN RAISE EXCEPTION 'Void reason required'; END IF;
      NEW.voided_at := COALESCE(OLD.voided_at,CURRENT_TIMESTAMP); NEW.voided_by := auth.uid();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user_registration(),public.sync_profile_shop_membership(),
  private.protect_legacy_transaction_identity(),private.protect_account_transfer() FROM PUBLIC,anon,authenticated;
