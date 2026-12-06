-- Cashbook AI access only. This does not change financial records or posting rules.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE private.ledger_mate_requests (
  id UUID PRIMARY KEY, actor UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id),
  kind TEXT NOT NULL CHECK (kind IN ('chat','health')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp() + INTERVAL '90 seconds',
  finished BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX ledger_mate_request_budget ON private.ledger_mate_requests(actor,kind,started_at DESC);
ALTER TABLE private.ledger_mate_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.ledger_mate_requests FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.ledger_mate_shop() RETURNS UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE shop UUID;
BEGIN
  SELECT m.organization_id INTO shop FROM public.profiles p
    JOIN public.organization_members m ON m.user_id=p.id AND m.organization_id=p.organization_id
    JOIN auth.users u ON u.id=m.user_id
  WHERE p.id=auth.uid() AND m.is_active AND m.role::TEXT IN ('OWNER','MANAGER','CASHIER')
    AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<now())
    AND private.current_user_meets_mfa_requirement()
    AND (m.role::TEXT<>'OWNER' OR auth.jwt()->>'aal'='aal2')
    AND EXISTS(SELECT 1 FROM auth.sessions s WHERE s.user_id=u.id
      AND s.id::TEXT=auth.jwt()->>'session_id' AND (s.not_after IS NULL OR s.not_after>now()));
  IF shop IS NULL THEN RAISE EXCEPTION 'Active shop, valid session and required MFA verification are needed' USING ERRCODE='42501'; END IF;
  RETURN shop;
END;
$$;

CREATE FUNCTION private.ledger_mate_begin(p_request UUID,p_kind TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE shop UUID:=private.ledger_mate_shop(); actor_id UUID:=auth.uid(); saved private.ledger_mate_requests;
  moment TIMESTAMPTZ:=clock_timestamp(); recent BIGINT; daily BIGINT; active BIGINT; minute_limit INTEGER; day_limit INTEGER;
BEGIN
  IF p_request IS NULL OR p_kind IS NULL OR p_kind NOT IN ('chat','health') THEN RAISE EXCEPTION 'Invalid AI request'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor_id::TEXT,6150));
  SELECT * INTO saved FROM private.ledger_mate_requests WHERE id=p_request;
  IF FOUND THEN
    IF saved.actor<>actor_id OR saved.organization_id<>shop OR saved.kind<>p_kind THEN RAISE EXCEPTION 'AI request identity does not match' USING ERRCODE='42501'; END IF;
    IF saved.finished OR saved.expires_at<=moment THEN RETURN jsonb_build_object('allowed',false,'retryAfterSeconds',90); END IF;
  ELSE
    minute_limit:=CASE WHEN p_kind='chat' THEN 8 ELSE 20 END;
    day_limit:=CASE WHEN p_kind='chat' THEN 120 ELSE 1000 END;
    SELECT count(*) FILTER(WHERE started_at>moment-INTERVAL '1 minute'),
      count(*) FILTER(WHERE started_at>moment-INTERVAL '24 hours'),
      count(*) FILTER(WHERE NOT finished AND expires_at>moment)
    INTO recent,daily,active FROM private.ledger_mate_requests WHERE actor=actor_id AND kind=p_kind;
    IF daily>=day_limit THEN RETURN jsonb_build_object('allowed',false,'retryAfterSeconds',86400); END IF;
    IF recent>=minute_limit THEN RETURN jsonb_build_object('allowed',false,'retryAfterSeconds',60); END IF;
    IF active>=2 THEN RETURN jsonb_build_object('allowed',false,'retryAfterSeconds',90); END IF;
    DELETE FROM private.ledger_mate_requests WHERE actor=actor_id AND started_at<moment-INTERVAL '7 days';
    INSERT INTO private.ledger_mate_requests(id,actor,organization_id,kind) VALUES(p_request,actor_id,shop,p_kind);
  END IF;
  RETURN jsonb_build_object('allowed',true,'organizationId',shop,'businessDate',
    (moment AT TIME ZONE (SELECT COALESCE(timezone,'Asia/Karachi') FROM public.organizations WHERE id=shop))::DATE::TEXT);
END;
$$;

CREATE FUNCTION private.ledger_mate_finish(p_request UUID) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  UPDATE private.ledger_mate_requests SET finished=true WHERE id=p_request AND actor=auth.uid();
$$;
CREATE FUNCTION public.ledger_mate_begin(p_request UUID,p_kind TEXT) RETURNS JSONB
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.ledger_mate_begin(p_request,p_kind); $$;
CREATE FUNCTION public.ledger_mate_finish(p_request UUID) RETURNS VOID
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.ledger_mate_finish(p_request); $$;
REVOKE ALL ON FUNCTION private.ledger_mate_shop(),private.ledger_mate_begin(UUID,TEXT),private.ledger_mate_finish(UUID),
  public.ledger_mate_begin(UUID,TEXT),public.ledger_mate_finish(UUID) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.ledger_mate_begin(UUID,TEXT),private.ledger_mate_finish(UUID),
  public.ledger_mate_begin(UUID,TEXT),public.ledger_mate_finish(UUID) TO authenticated;

-- Live history still permits one chat; fresh history may already have removed this constraint.
DO $$
DECLARE columns TEXT[];
BEGIN
  SELECT array_agg(a.attname::TEXT ORDER BY k.ordinality) INTO columns
  FROM pg_constraint c CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY k(attnum,ordinality)
    JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum
  WHERE c.conrelid='public.ai_accountant_conversations'::regclass AND c.conname='ai_accountant_conversations_org_user_unique' AND c.contype='u';
  IF columns IS NOT NULL THEN
    IF columns<>ARRAY['organization_id','user_id'] THEN RAISE EXCEPTION 'Review unexpected chat uniqueness before migration'; END IF;
    ALTER TABLE public.ai_accountant_conversations DROP CONSTRAINT ai_accountant_conversations_org_user_unique;
  END IF;
END;
$$;
CREATE INDEX IF NOT EXISTS ai_accountant_conversations_owner_updated_idx
  ON public.ai_accountant_conversations(organization_id,user_id,updated_at DESC);
