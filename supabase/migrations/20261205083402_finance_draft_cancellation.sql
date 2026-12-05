-- Serialize cancellation with posting. An unknown acknowledgement must never allow a duplicate new intent.
CREATE FUNCTION private.finance_cancel_operation(shop UUID, operation UUID, reason TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor UUID; existing public.finance_operations; intent JSONB;
BEGIN
  actor:=private.finance_actor(shop,'WRITE');
  PERFORM 1 FROM public.organizations WHERE id=shop FOR KEY SHARE;
  actor:=private.finance_actor(shop,'WRITE');
  IF operation IS NULL OR NULLIF(btrim(reason),'') IS NULL OR length(reason)>1000 THEN RAISE EXCEPTION 'Cancellation identity and reason required'; END IF;
  PERFORM 1 FROM public.finance_settings WHERE organization_id=shop FOR UPDATE;
  SELECT * INTO existing FROM public.finance_operations WHERE organization_id=shop AND operation_id=operation;
  IF FOUND THEN
    IF existing.actor_id<>actor THEN RAISE EXCEPTION 'This operation belongs to a different user'; END IF;
    IF existing.payload->>'cancelled'='true' THEN RETURN jsonb_build_object('status','CANCELLED'); END IF;
    IF existing.receipt IS NULL THEN RAISE EXCEPTION 'Operation is still unresolved; retry later'; END IF;
    RETURN jsonb_build_object('status','POSTED','receipt',existing.receipt);
  END IF;
  intent:=jsonb_build_object('cancelled',true,'reason',reason);
  INSERT INTO public.finance_operations(organization_id,operation_id,actor_id,payload,payload_hash,receipt)
    VALUES(shop,operation,actor,intent,encode(sha256(convert_to(intent::TEXT,'UTF8')),'hex'),jsonb_build_object('cancelled',true));
  INSERT INTO public.finance_audit(organization_id,actor_id,action,reason,details)
    VALUES(shop,actor,'CANCEL_UNPOSTED_OPERATION',reason,jsonb_build_object('operationId',operation));
  RETURN jsonb_build_object('status','CANCELLED');
END;
$$;
CREATE FUNCTION public.finance_cancel_operation(p_org UUID,p_operation UUID,p_reason TEXT)
RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_cancel_operation(p_org,p_operation,p_reason); $$;
REVOKE ALL ON FUNCTION private.finance_cancel_operation(UUID,UUID,TEXT),public.finance_cancel_operation(UUID,UUID,TEXT) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_cancel_operation(UUID,UUID,TEXT),public.finance_cancel_operation(UUID,UUID,TEXT) TO authenticated;
