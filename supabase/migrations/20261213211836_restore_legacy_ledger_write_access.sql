-- A deployed rollback can reopen a verified legacy ledger and archive the imported book.
-- Installing this migration alone does not switch either ledger.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.accounting_books ADD COLUMN legacy_reactivated_at timestamptz;

CREATE FUNCTION private.accounting_guard_legacy_reactivation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  cutover private.accounting_legacy_cutovers;
  snapshot jsonb;
  source record;
BEGIN
  IF OLD.legacy_reactivated_at IS NOT NULL THEN
    RAISE EXCEPTION 'The imported accounting book is archived and read-only' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF NEW.legacy_reactivated_at IS NULL THEN
    RETURN NEW;
  END IF;

  -- The UPDATE holds the book row lock also used by accounting_write.
  SELECT c.* INTO cutover
  FROM private.accounting_legacy_cutovers c
  JOIN public.organizations o ON o.id = c.organization_id AND o.accounting_cutover_book = c.book_id
  WHERE c.book_id = OLD.id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reopening the legacy ledger requires a completed cutover' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.accounting_operations
    WHERE book_id = OLD.id AND operation = cutover.operation AND intent->>'action' = 'IMPORT'
  ) OR EXISTS (
    SELECT 1 FROM public.accounting_operations
    WHERE book_id = OLD.id AND operation <> cutover.operation
  ) THEN
    RAISE EXCEPTION 'Reconcile changes in the imported accounting book before reopening the legacy ledger' USING ERRCODE = '55000';
  END IF;

  SELECT (r.value->>'json')::jsonb INTO STRICT snapshot
  FROM public.accounting_import_archives a
  CROSS JOIN LATERAL jsonb_array_elements(a.rows) r
  WHERE a.book_id = OLD.id AND r.value->>'kind' = 'authoritative-supplement';
  IF snapshot->>'organizationId' IS DISTINCT FROM cutover.organization_id::text THEN
    RAISE EXCEPTION 'The archive does not identify the original legacy organization' USING ERRCODE = '55000';
  END IF;
  FOR source IN
    SELECT * FROM (VALUES
      ('transactions', 'transactions'),
      ('transfers', 'account_transfers'),
      ('movements', 'account_ledger_entries'),
      ('paymentAccounts', 'payment_accounts'),
      ('categories', 'categories'),
      ('drafts', 'transaction_drafts')
    ) AS sources(archive_key, table_name)
  LOOP
    IF private.accounting_source_rows(source.table_name, cutover.organization_id)
       IS DISTINCT FROM private.accounting_sorted_rows(COALESCE(snapshot->source.archive_key, '[]'::jsonb)) THEN
      RAISE EXCEPTION 'Legacy source differs from the archived snapshot: %', source.archive_key USING ERRCODE = '55000';
    END IF;
  END LOOP;
  NEW.legacy_reactivated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

CREATE TRIGGER accounting_legacy_reactivation_guard BEFORE UPDATE OR DELETE ON public.accounting_books
FOR EACH ROW EXECUTE FUNCTION private.accounting_guard_legacy_reactivation();

CREATE OR REPLACE FUNCTION private.accounting_legacy_write_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  org uuid;
  fenced uuid;
  before_org uuid;
  after_org uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    before_org := (to_jsonb(OLD)->>'organization_id')::uuid;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    after_org := (to_jsonb(NEW)->>'organization_id')::uuid;
  END IF;
  FOR org IN SELECT DISTINCT value FROM unnest(ARRAY[before_org, after_org]) value WHERE value IS NOT NULL ORDER BY value
  LOOP
    SELECT accounting_cutover_book INTO fenced FROM public.organizations WHERE id = org FOR SHARE;
    IF fenced IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.accounting_books WHERE id = fenced AND legacy_reactivated_at IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'This legacy ledger is read-only after accounting migration. Open the new accounting book.' USING ERRCODE = '55000';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.accounting_guard_legacy_reactivation(), private.accounting_legacy_write_guard()
FROM PUBLIC, anon, authenticated;
