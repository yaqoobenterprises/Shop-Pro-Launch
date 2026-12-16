BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Retain the guarded implementations outside the exposed Data API schema.
-- Invoker wrappers keep the client RPC contract and authenticated grants intact.
ALTER FUNCTION public.customer_credit_read(jsonb) SET SCHEMA private;
ALTER FUNCTION public.customer_credit_write(uuid,text,jsonb) SET SCHEMA private;

CREATE FUNCTION public.customer_credit_read(p_query jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.customer_credit_read(p_query)
$$;
CREATE FUNCTION public.customer_credit_write(p_operation uuid,p_action text,p_data jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.customer_credit_write(p_operation,p_action,p_data)
$$;

REVOKE ALL ON FUNCTION public.customer_credit_read(jsonb), public.customer_credit_write(uuid,text,jsonb),
  private.customer_credit_read(jsonb), private.customer_credit_write(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.customer_credit_read(jsonb), public.customer_credit_write(uuid,text,jsonb),
  private.customer_credit_read(jsonb), private.customer_credit_write(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
