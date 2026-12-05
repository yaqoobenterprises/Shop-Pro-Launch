CREATE TABLE public.finance_staff_invites (
  request_id UUID PRIMARY KEY, organization_id UUID NOT NULL REFERENCES public.organizations(id),
  email TEXT NOT NULL, full_name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('CASHIER','MANAGER')),
  state TEXT NOT NULL DEFAULT 'RESERVED' CHECK(state IN ('RESERVED','READY')), user_id UUID,
  created_by UUID NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX finance_staff_invites_recent ON public.finance_staff_invites(organization_id,created_at);
ALTER TABLE public.finance_staff_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_staff_invites FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.finance_staff_owner()
RETURNS UUID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE shop UUID;
BEGIN
  SELECT organization_id INTO shop FROM public.profiles WHERE id=auth.uid();
  PERFORM private.finance_actor(shop,'OWNER'); RETURN shop;
END;
$$;
CREATE FUNCTION private.finance_staff_list()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE shop UUID:=private.finance_staff_owner(); result JSONB;
BEGIN
  SELECT COALESCE(jsonb_agg(jsonb_build_object('userId',m.user_id,'name',p.full_name,'email',p.email,'role',m.role,
    'active',m.is_active,'version',m.access_version,'emailConfirmed',u.email_confirmed_at IS NOT NULL) ORDER BY p.full_name),'[]') INTO result
    FROM public.organization_members m JOIN public.profiles p ON p.id=m.user_id AND p.organization_id=shop
      JOIN auth.users u ON u.id=m.user_id WHERE m.organization_id=shop;
  RETURN jsonb_build_object('source','CLOUD','asOf',now(),'rows',result);
END;
$$;
CREATE FUNCTION private.finance_staff_prepare(request UUID, email TEXT, full_name TEXT, staff_role TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE shop UUID:=private.finance_staff_owner(); existing public.finance_staff_invites; target auth.users; member public.organization_members;
  normalized TEXT:=lower(btrim(email));
BEGIN
  PERFORM 1 FROM public.organizations WHERE id=shop FOR UPDATE;
  PERFORM private.finance_actor(shop,'OWNER');
  IF request IS NULL OR normalized IS NULL OR length(normalized)>254 OR normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    OR length(btrim(full_name)) NOT BETWEEN 1 AND 160 OR staff_role NOT IN ('CASHIER','MANAGER') THEN RAISE EXCEPTION 'Enter a staff name, email and supported role'; END IF;
  SELECT * INTO existing FROM public.finance_staff_invites WHERE request_id=request;
  IF FOUND THEN
    IF existing.organization_id<>shop OR existing.created_by<>auth.uid() OR existing.email<>normalized OR existing.full_name<>btrim(full_name) OR existing.role<>staff_role THEN
      RAISE EXCEPTION 'Invitation key already belongs to another request'; END IF;
    IF existing.state='READY' THEN RETURN jsonb_build_object('requestId',request,'email',normalized,'state','READY','userId',existing.user_id); END IF;
  END IF;
  SELECT * INTO target FROM auth.users u WHERE lower(u.email)=normalized AND u.deleted_at IS NULL;
  IF target.id IS NOT NULL AND (EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=target.id AND p.organization_id IS DISTINCT FROM shop)
    OR EXISTS(SELECT 1 FROM public.organization_members m WHERE m.user_id=target.id AND m.organization_id<>shop)
    OR EXISTS(SELECT 1 FROM public.shop_members m WHERE m.user_id=target.id AND m.organization_id<>shop)) THEN
    RAISE EXCEPTION 'This account belongs to another shop; it cannot be reassigned'; END IF;
  SELECT * INTO member FROM public.organization_members WHERE organization_id=shop AND user_id=target.id;
  IF member.is_active AND target.email_confirmed_at IS NOT NULL THEN
    RETURN jsonb_build_object('requestId',request,'email',normalized,'state','ALREADY_MEMBER','userId',target.id); END IF;
  IF member.is_active AND member.role<>staff_role THEN RAISE EXCEPTION 'Use access management to change this existing staff role first'; END IF;
  IF existing.request_id IS NOT NULL THEN
    RETURN jsonb_build_object('requestId',request,'email',normalized,'state','RESERVED','userId',target.id,'emailConfirmed',target.email_confirmed_at IS NOT NULL); END IF;
  IF (SELECT count(*) FROM public.organization_members WHERE organization_id=shop AND is_active)>=20 AND NOT COALESCE(member.is_active,false) THEN
    RAISE EXCEPTION 'This shop has reached its active staff limit'; END IF;
  IF (SELECT count(*) FROM public.finance_staff_invites WHERE organization_id=shop AND created_at>now()-INTERVAL '1 hour')>=10 THEN
    RAISE EXCEPTION 'Invitation allowance reached; wait before creating more links'; END IF;
  INSERT INTO public.finance_staff_invites(request_id,organization_id,email,full_name,role,created_by)
    VALUES(request,shop,normalized,btrim(full_name),staff_role,auth.uid());
  RETURN jsonb_build_object('requestId',request,'email',normalized,'state','RESERVED','userId',target.id,'emailConfirmed',target.email_confirmed_at IS NOT NULL);
END;
$$;
CREATE FUNCTION private.finance_staff_finish(request UUID, target_user UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE shop UUID:=private.finance_staff_owner(); invitation public.finance_staff_invites; target auth.users;
BEGIN
  PERFORM 1 FROM public.organizations WHERE id=shop FOR UPDATE;
  PERFORM private.finance_actor(shop,'OWNER');
  SELECT * INTO invitation FROM public.finance_staff_invites WHERE request_id=request AND organization_id=shop AND created_by=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation is unavailable'; END IF;
  IF invitation.state='READY' THEN RETURN jsonb_build_object('state','READY','userId',invitation.user_id); END IF;
  SELECT * INTO target FROM auth.users WHERE id=target_user AND deleted_at IS NULL AND lower(email)=invitation.email;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM public.profiles WHERE id=target_user AND organization_id IS DISTINCT FROM shop)
    OR EXISTS(SELECT 1 FROM public.organization_members WHERE user_id=target_user AND organization_id<>shop)
    OR EXISTS(SELECT 1 FROM public.shop_members WHERE user_id=target_user AND organization_id<>shop) THEN
    RAISE EXCEPTION 'Invitation user does not match this shop and email'; END IF;
  INSERT INTO public.organization_members(organization_id,user_id,role,is_active) VALUES(shop,target_user,invitation.role,true)
    ON CONFLICT(organization_id,user_id) DO UPDATE SET role=EXCLUDED.role,is_active=true;
  INSERT INTO public.profiles(id,organization_id,email,full_name,role,is_active) VALUES(target_user,shop,invitation.email,invitation.full_name,invitation.role,true)
    ON CONFLICT(id) DO UPDATE SET full_name=EXCLUDED.full_name,role=EXCLUDED.role,is_active=true;
  UPDATE public.finance_staff_invites SET state='READY',user_id=target_user WHERE request_id=request;
  INSERT INTO public.finance_audit(organization_id,actor_id,action,entity_id,details)
    VALUES(shop,auth.uid(),'STAFF_INVITED',target_user,jsonb_build_object('role',invitation.role,'requestId',request));
  RETURN jsonb_build_object('state','READY','userId',target_user);
END;
$$;
CREATE FUNCTION private.finance_staff_access(target_user UUID, staff_role TEXT, active BOOLEAN, expected_version INTEGER, reason TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE shop UUID:=private.finance_staff_owner(); member public.organization_members;
BEGIN
  PERFORM 1 FROM public.organizations WHERE id=shop FOR UPDATE;
  PERFORM private.finance_actor(shop,'OWNER');
  IF staff_role NOT IN ('OWNER','MANAGER','CASHIER') OR active IS NULL OR NULLIF(btrim(reason),'') IS NULL THEN RAISE EXCEPTION 'Access change needs a role, status and reason'; END IF;
  UPDATE public.organization_members m SET role=staff_role,is_active=active WHERE m.organization_id=shop AND m.user_id=target_user
    AND m.access_version=expected_version RETURNING * INTO member;
  IF NOT FOUND THEN RAISE EXCEPTION 'Staff access changed; reload before retrying'; END IF;
  UPDATE public.profiles SET role=staff_role,is_active=active WHERE id=target_user AND organization_id=shop;
  INSERT INTO public.finance_audit(organization_id,actor_id,action,entity_id,reason,details)
    VALUES(shop,auth.uid(),'STAFF_ACCESS_CHANGED',target_user,reason,jsonb_build_object('role',staff_role,'active',active,'version',member.access_version));
  RETURN jsonb_build_object('userId',target_user,'role',staff_role,'active',active,'version',member.access_version);
END;
$$;
CREATE FUNCTION public.finance_staff_list() RETURNS JSONB LANGUAGE sql STABLE SET search_path='' AS $$ SELECT private.finance_staff_list(); $$;
CREATE FUNCTION public.finance_staff_prepare(p_request UUID,p_email TEXT,p_name TEXT,p_role TEXT) RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_staff_prepare(p_request,p_email,p_name,p_role); $$;
CREATE FUNCTION public.finance_staff_finish(p_request UUID,p_user UUID) RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_staff_finish(p_request,p_user); $$;
CREATE FUNCTION public.finance_staff_access(p_user UUID,p_role TEXT,p_active BOOLEAN,p_version INTEGER,p_reason TEXT) RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_staff_access(p_user,p_role,p_active,p_version,p_reason); $$;
REVOKE ALL ON FUNCTION private.finance_staff_owner(),private.finance_staff_list(),private.finance_staff_prepare(UUID,TEXT,TEXT,TEXT),private.finance_staff_finish(UUID,UUID),private.finance_staff_access(UUID,TEXT,BOOLEAN,INTEGER,TEXT),
  public.finance_staff_list(),public.finance_staff_prepare(UUID,TEXT,TEXT,TEXT),public.finance_staff_finish(UUID,UUID),public.finance_staff_access(UUID,TEXT,BOOLEAN,INTEGER,TEXT) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_staff_list(),private.finance_staff_prepare(UUID,TEXT,TEXT,TEXT),private.finance_staff_finish(UUID,UUID),private.finance_staff_access(UUID,TEXT,BOOLEAN,INTEGER,TEXT),
  public.finance_staff_list(),public.finance_staff_prepare(UUID,TEXT,TEXT,TEXT),public.finance_staff_finish(UUID,UUID),public.finance_staff_access(UUID,TEXT,BOOLEAN,INTEGER,TEXT) TO authenticated;
