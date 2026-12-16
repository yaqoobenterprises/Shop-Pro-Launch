-- Input signatures from the migrated public API.
SELECT jsonb_agg(to_jsonb(signature) ORDER BY name)::text
FROM (
  SELECT p.proname AS name, coalesce((
    SELECT jsonb_agg(jsonb_build_object('name',p.proargnames[a.n],
      'type',format_type(a.type,NULL),'optional',a.n > p.pronargs-p.pronargdefaults) ORDER BY a.n)
    FROM unnest(p.proargtypes) WITH ORDINALITY AS a(type,n)
  ),'[]'::jsonb) AS arguments
  FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
  WHERE ns.nspname='public' AND p.proname IN (
    'cashbook_workspace','cashbook_read_revision','cashbook_read_page','cashbook_read_report',
    'cashbook_account_statement','cashbook_activity_page','cashbook_monthly_summary','customer_credit_read','customer_credit_write',
    'prepare_paper_register','commit_paper_register'
  )
) signature;
