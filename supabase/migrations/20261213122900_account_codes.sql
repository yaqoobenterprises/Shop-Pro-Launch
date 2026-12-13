BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Code assignment attaches metadata to existing IDs. Financial records and balances are untouched.
CREATE TABLE private.shop_account_sequences (
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  family text NOT NULL CHECK(family IN ('1010','1100','2100')),
  last_number bigint NOT NULL CHECK(last_number > 0),
  PRIMARY KEY(organization_id,family)
);

CREATE TABLE private.shop_subaccount_codes (
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  family text NOT NULL CHECK(family IN ('1010','1100','2100')),
  source_id uuid NOT NULL,
  sequence_number bigint NOT NULL CHECK(sequence_number > 0),
  account_number text GENERATED ALWAYS AS (
    family || '-' || lpad(sequence_number::text, greatest(6,length(sequence_number::text)), '0')
  ) STORED,
  PRIMARY KEY(organization_id,family,source_id),
  UNIQUE(organization_id,account_number)
);

-- Keep backfill and trigger installation aboard the same transaction as account creation.
LOCK TABLE public.payment_accounts,public.inventory_parties IN SHARE ROW EXCLUSIVE MODE;
WITH sources AS (
  SELECT organization_id,id,'1010' AS family FROM public.payment_accounts
  UNION ALL
  SELECT organization_id,id,CASE kind WHEN 'customer' THEN '1100' ELSE '2100' END FROM public.inventory_parties
)
INSERT INTO private.shop_subaccount_codes(organization_id,family,source_id,sequence_number)
SELECT organization_id,family,id,row_number() OVER(PARTITION BY organization_id,family ORDER BY id)
FROM sources;

INSERT INTO private.shop_account_sequences(organization_id,family,last_number)
SELECT organization_id,family,max(sequence_number)
FROM private.shop_subaccount_codes GROUP BY organization_id,family;

CREATE FUNCTION private.assign_shop_subaccount_code() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE account_family text; next_code bigint;
BEGIN
  IF TG_TABLE_NAME = 'payment_accounts' THEN
    account_family := '1010';
  ELSE
    account_family := CASE NEW.kind WHEN 'customer' THEN '1100' ELSE '2100' END;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM private.shop_subaccount_codes
      WHERE organization_id=NEW.organization_id AND family=account_family AND source_id=NEW.id) THEN
    INSERT INTO private.shop_account_sequences AS seq(organization_id,family,last_number)
    VALUES (NEW.organization_id,account_family,1)
    ON CONFLICT (organization_id,family) DO UPDATE SET last_number=seq.last_number+1
    RETURNING last_number INTO next_code;
    INSERT INTO private.shop_subaccount_codes(organization_id,family,source_id,sequence_number)
    VALUES (NEW.organization_id,account_family,NEW.id,next_code);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER shop_cash_account_code AFTER INSERT ON public.payment_accounts
FOR EACH ROW EXECUTE FUNCTION private.assign_shop_subaccount_code();
CREATE TRIGGER shop_party_account_code AFTER INSERT ON public.inventory_parties
FOR EACH ROW EXECUTE FUNCTION private.assign_shop_subaccount_code();

-- Preserve the original party contract and attach the accounting identity.
CREATE OR REPLACE FUNCTION private.party_contact_json(c public.inventory_parties) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object(
    'id',c.id,'kind',CASE c.kind WHEN 'customer' THEN 'CUSTOMER' ELSE 'SUPPLIER' END,
    'name',c.name,'phone',c.phone,'notes',c.notes,'active',c.active,'version',c.version,
    'accountNumber',(SELECT account_number FROM private.shop_subaccount_codes WHERE organization_id=c.organization_id
      AND family=CASE c.kind WHEN 'customer' THEN '1100' ELSE '2100' END AND source_id=c.id),
    'dueMinor',coalesce((SELECT sum(remaining_minor) FROM private.party_document_balances
      WHERE organization_id=c.organization_id AND party_id=c.id AND voided_at IS NULL),0)::text,
    'advanceMinor',coalesce((SELECT sum(remaining_minor) FROM private.party_payment_balances
      WHERE organization_id=c.organization_id AND party_id=c.id AND voided_at IS NULL),0)::text,
    'overdueMinor',coalesce((SELECT sum(remaining_minor) FROM private.party_document_balances
      WHERE organization_id=c.organization_id AND party_id=c.id AND voided_at IS NULL AND due_date<private.party_today(c.organization_id)),0)::text);
$$;

REVOKE ALL ON private.shop_account_sequences,private.shop_subaccount_codes FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.assign_shop_subaccount_code() FROM PUBLIC,anon,authenticated;

-- Keep accounting dates stable if the shop changes its timezone later.
CREATE TABLE private.shop_party_event_dates (
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  event text NOT NULL CHECK(event IN ('document_void','payment_void','allocate','unallocate')),
  source_id uuid NOT NULL,
  business_date date NOT NULL,
  PRIMARY KEY(organization_id,event,source_id)
);

LOCK TABLE public.party_documents,public.party_payments,public.party_allocations IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO private.shop_party_event_dates(organization_id,event,source_id,business_date)
SELECT d.organization_id,'document_void',d.id,(d.voided_at AT TIME ZONE coalesce(nullif(o.timezone,''),'Asia/Karachi'))::date
FROM public.party_documents d JOIN public.organizations o ON o.id=d.organization_id WHERE d.voided_at IS NOT NULL
UNION ALL
SELECT p.organization_id,'payment_void',p.id,coalesce(l.business_date,
    (p.voided_at AT TIME ZONE coalesce(nullif(o.timezone,''),'Asia/Karachi'))::date)
FROM public.party_payments p JOIN public.organizations o ON o.id=p.organization_id
LEFT JOIN public.account_ledger_entries l ON l.organization_id=p.organization_id AND l.party_payment_id=p.id AND l.entry_type='PARTY_REVERSAL'
WHERE p.voided_at IS NOT NULL
UNION ALL
SELECT a.organization_id,'allocate',a.id,
  CASE WHEN a.created_at=p.created_at THEN p.business_date ELSE (a.created_at AT TIME ZONE coalesce(nullif(o.timezone,''),'Asia/Karachi'))::date END
FROM public.party_allocations a JOIN public.organizations o ON o.id=a.organization_id
JOIN public.party_payments p ON p.organization_id=a.organization_id AND p.id=a.payment_id
UNION ALL
SELECT a.organization_id,'unallocate',a.id,(a.voided_at AT TIME ZONE coalesce(nullif(o.timezone,''),'Asia/Karachi'))::date
FROM public.party_allocations a JOIN public.organizations o ON o.id=a.organization_id WHERE a.voided_at IS NOT NULL;

CREATE FUNCTION private.track_party_event_day() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE event_name text; event_day date := private.party_today(NEW.organization_id);
BEGIN
  IF TG_OP='INSERT' THEN
    event_name:='allocate';
    SELECT p.business_date INTO event_day FROM public.party_payments p
    WHERE p.organization_id=NEW.organization_id AND p.id=NEW.payment_id AND p.created_at=NEW.created_at;
    event_day:=coalesce(event_day,private.party_today(NEW.organization_id));
  ELSIF NEW.voided_at IS NOT NULL AND OLD.voided_at IS NULL THEN
    event_name:=CASE TG_TABLE_NAME WHEN 'party_allocations' THEN 'unallocate'
      WHEN 'party_documents' THEN 'document_void' ELSE 'payment_void' END;
  ELSE RETURN NEW;
  END IF;
  INSERT INTO private.shop_party_event_dates(organization_id,event,source_id,business_date)
  VALUES (NEW.organization_id,event_name,NEW.id,event_day);
  RETURN NEW;
END;
$$;
CREATE TRIGGER account_allocation_days AFTER INSERT OR UPDATE ON public.party_allocations
FOR EACH ROW EXECUTE FUNCTION private.track_party_event_day();
CREATE TRIGGER account_party_document_void_day AFTER UPDATE ON public.party_documents
FOR EACH ROW EXECUTE FUNCTION private.track_party_event_day();
CREATE TRIGGER account_party_payment_void_day AFTER UPDATE ON public.party_payments
FOR EACH ROW EXECUTE FUNCTION private.track_party_event_day();
REVOKE ALL ON private.shop_party_event_dates FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.track_party_event_day() FROM PUBLIC,anon,authenticated;

COMMIT;

