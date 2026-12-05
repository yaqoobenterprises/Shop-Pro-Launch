-- Reconcile the verified live single-conversation constraint without replaying
-- an unrelated historical authorization proposal or changing existing messages.
SET LOCAL lock_timeout='5s';
CREATE FUNCTION private.finance_chat_access(shop UUID,candidate_user UUID)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF candidate_user IS DISTINCT FROM auth.uid() OR auth.uid() IS NULL THEN RETURN false; END IF;
  PERFORM private.finance_actor(shop,'FINANCE'); RETURN true;
EXCEPTION WHEN raise_exception THEN RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION private.finance_chat_access(UUID,UUID) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_chat_access(UUID,UUID) TO authenticated;
DO $$ DECLARE definition TEXT; policy RECORD; target TEXT; BEGIN
  IF to_regclass('public.ai_accountant_conversations') IS NULL THEN RETURN; END IF;
  SELECT pg_get_constraintdef(oid) INTO definition FROM pg_constraint
    WHERE conrelid='public.ai_accountant_conversations'::regclass AND conname='ai_accountant_conversations_org_user_unique';
  IF definition IS NOT NULL THEN
    IF definition<>'UNIQUE (organization_id, user_id)' THEN RAISE EXCEPTION 'Unexpected chat uniqueness definition: review migration drift'; END IF;
    ALTER TABLE public.ai_accountant_conversations DROP CONSTRAINT ai_accountant_conversations_org_user_unique;
  END IF;
  CREATE INDEX IF NOT EXISTS ai_accountant_conversations_owner_updated_idx
    ON public.ai_accountant_conversations(organization_id,user_id,updated_at DESC);
  FOREACH target IN ARRAY ARRAY['ai_accountant_conversations','ai_accountant_messages'] LOOP
    FOR policy IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename=target LOOP
      EXECUTE format('DROP POLICY %I ON public.%I',policy.policyname,target);
    END LOOP;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',target);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon,authenticated',target);
    EXECUTE format('GRANT SELECT,INSERT ON public.%I TO authenticated',target);
    EXECUTE format('CREATE POLICY chat_select_own ON public.%I FOR SELECT TO authenticated USING (private.finance_chat_access(organization_id,user_id))',target);
    EXECUTE format('CREATE POLICY chat_insert_own ON public.%I FOR INSERT TO authenticated WITH CHECK (private.finance_chat_access(organization_id,user_id))',target);
    EXECUTE format('CREATE POLICY chat_update_own ON public.%I FOR UPDATE TO authenticated USING (private.finance_chat_access(organization_id,user_id)) WITH CHECK (private.finance_chat_access(organization_id,user_id))',target);
  END LOOP;
  GRANT UPDATE(title,updated_at) ON public.ai_accountant_conversations TO authenticated;
  GRANT UPDATE(content),DELETE ON public.ai_accountant_messages TO authenticated;
  CREATE POLICY chat_delete_own ON public.ai_accountant_messages FOR DELETE TO authenticated
    USING(private.finance_chat_access(organization_id,user_id));
END $$;
