-- Existing category identities become chart accounts. Financial source records are untouched.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE private.shop_account_sequences
  DROP CONSTRAINT shop_account_sequences_family_check,
  ADD CHECK (family IN ('1010','1100','2100','4200','6300'));
ALTER TABLE private.shop_subaccount_codes
  DROP CONSTRAINT shop_subaccount_codes_family_check,
  ADD CHECK (family IN ('1010','1100','2100','4200','6300'));

LOCK TABLE public.transactions,public.audit_log,public.account_ledger_entries,public.categories
  IN SHARE ROW EXCLUSIVE MODE;
WITH sources AS (
  SELECT organization_id,id,CASE kind WHEN 'income' THEN '4200' ELSE '6300' END AS family
  FROM public.categories
  UNION
  SELECT t.organization_id,t.category_id,CASE t.type WHEN 'income' THEN '4200' ELSE '6300' END
  FROM public.transactions t WHERE t.category_id IS NOT NULL AND t.type IN ('income','expense')
  UNION
  SELECT a.organization_id,(snapshot.data->>'category_id')::uuid,
    CASE snapshot.data->>'type' WHEN 'income' THEN '4200' ELSE '6300' END
  FROM public.audit_log a CROSS JOIN LATERAL (VALUES (a.old_data),(a.new_data)) snapshot(data)
  WHERE snapshot.data->>'category_id' IS NOT NULL AND snapshot.data->>'type' IN ('income','expense')
)
INSERT INTO private.shop_subaccount_codes(organization_id,family,source_id,sequence_number)
SELECT organization_id,family,id,row_number() OVER(PARTITION BY organization_id,family ORDER BY id)
FROM sources;
INSERT INTO private.shop_account_sequences(organization_id,family,last_number)
SELECT organization_id,family,max(sequence_number)
FROM private.shop_subaccount_codes WHERE family IN ('4200','6300') GROUP BY organization_id,family;

CREATE OR REPLACE FUNCTION private.assign_shop_subaccount_code() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE account_family text; next_code bigint;
BEGIN
  IF TG_TABLE_NAME='payment_accounts' THEN
    account_family:='1010';
  ELSIF TG_TABLE_NAME='categories' THEN
    account_family:=CASE NEW.kind WHEN 'income' THEN '4200' ELSE '6300' END;
  ELSE
    account_family:=CASE NEW.kind WHEN 'customer' THEN '1100' ELSE '2100' END;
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
CREATE TRIGGER shop_category_account_code AFTER INSERT OR UPDATE OF kind ON public.categories
FOR EACH ROW EXECUTE FUNCTION private.assign_shop_subaccount_code();

-- Capture the transaction state alongside new immutable cash movements. This avoids
-- relying on audit timestamps for new reversals, including multiple edits in one transaction.
ALTER TABLE public.account_ledger_entries
  ADD COLUMN cashbook_posting_kind public.transaction_type,
  ADD COLUMN cashbook_category_id uuid,
  ADD CHECK (cashbook_posting_kind IS NULL OR transaction_id IS NOT NULL),
  ADD CHECK (cashbook_category_id IS NULL OR cashbook_posting_kind IS NOT NULL);

CREATE FUNCTION private.apply_account_delta(
  target_account_id uuid, target_org_id uuid, delta_paisa bigint, target_entry_type text,
  target_date date, target_user_id uuid, target_transaction_id uuid, target_transfer_id uuid,
  target_inventory_payment_id uuid, target_posting_kind public.transaction_type, target_category_id uuid
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE new_balance bigint;
BEGIN
  IF delta_paisa = 0 THEN RETURN; END IF;
  UPDATE public.payment_accounts
  SET balance_paisa=balance_paisa+delta_paisa,
      current_balance=(balance_paisa+delta_paisa)::numeric/100
  WHERE id=target_account_id AND organization_id=target_org_id
    AND (is_active OR (target_inventory_payment_id IS NOT NULL AND target_entry_type='REVERSAL'))
  RETURNING balance_paisa INTO new_balance;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account does not belong to this shop or is inactive'; END IF;
  INSERT INTO public.account_ledger_entries(
    organization_id,account_id,transaction_id,transfer_id,entry_type,
    amount_paisa,balance_after_paisa,business_date,created_by,inventory_payment_id,
    cashbook_posting_kind,cashbook_category_id
  ) VALUES (
    target_org_id,target_account_id,target_transaction_id,target_transfer_id,target_entry_type,
    delta_paisa,new_balance,target_date,target_user_id,target_inventory_payment_id,
    target_posting_kind,target_category_id
  );
END;
$$;
REVOKE ALL ON FUNCTION private.apply_account_delta(uuid,uuid,bigint,text,date,uuid,uuid,uuid,uuid,public.transaction_type,uuid)
  FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.apply_account_delta(
  target_account_id uuid, target_org_id uuid, delta_paisa bigint, target_entry_type text,
  target_date date, target_user_id uuid, target_transaction_id uuid, target_transfer_id uuid,
  target_inventory_payment_id uuid
) RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT private.apply_account_delta(target_account_id,target_org_id,delta_paisa,target_entry_type,
    target_date,target_user_id,target_transaction_id,target_transfer_id,target_inventory_payment_id,NULL,NULL)
$$;

CREATE OR REPLACE FUNCTION private.post_ledger_transaction()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_delta bigint; new_delta bigint;
BEGIN
  IF (NEW.type::text='asset_purchase' OR (TG_OP='UPDATE' AND OLD.type::text='asset_purchase'))
    AND private.party_role(NEW.organization_id) IS NULL THEN
    RAISE EXCEPTION 'Asset purchases require active verified owner or manager access' USING ERRCODE='42501';
  END IF;
  IF TG_OP='UPDATE' THEN
    IF NOT OLD.account_posted THEN RETURN NEW; END IF;
    IF NEW.status=OLD.status AND NEW.account_id=OLD.account_id
      AND NEW.amount_paisa=OLD.amount_paisa AND NEW.type=OLD.type AND NEW.business_date=OLD.business_date
      AND NEW.adjustment_dir IS NOT DISTINCT FROM OLD.adjustment_dir THEN RETURN NEW; END IF;
    IF OLD.status='active' THEN
      old_delta:=private.ledger_transaction_delta(OLD.type,OLD.amount_paisa,OLD.adjustment_dir);
      PERFORM private.apply_account_delta(OLD.account_id,OLD.organization_id,-old_delta,'REVERSAL',
        OLD.business_date,coalesce(auth.uid(),OLD.created_by),OLD.id,NULL,NULL,OLD.type,OLD.category_id);
    END IF;
  END IF;
  IF NEW.status='active' THEN
    new_delta:=private.ledger_transaction_delta(NEW.type,NEW.amount_paisa,NEW.adjustment_dir);
    PERFORM private.apply_account_delta(NEW.account_id,NEW.organization_id,new_delta,
      CASE NEW.type WHEN 'capital_in' THEN 'CAPITAL' WHEN 'investment' THEN 'INVESTMENT'
        WHEN 'withdrawal' THEN 'WITHDRAWAL' WHEN 'adjustment' THEN 'ADJUSTMENT' ELSE upper(NEW.type::text) END,
      NEW.business_date,CASE WHEN TG_OP='INSERT' THEN NEW.created_by ELSE coalesce(auth.uid(),NEW.created_by) END,
      NEW.id,NULL,NULL,NEW.type,NEW.category_id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE VIEW private.shop_chart_of_accounts AS
SELECT a.organization_id,'money:'||a.id::text AS code,a.name,'Asset'::text AS kind,ids.account_number
FROM public.payment_accounts a
JOIN private.shop_subaccount_codes ids ON ids.organization_id=a.organization_id AND ids.family='1010' AND ids.source_id=a.id
UNION ALL
SELECT o.id,c.code,c.name,c.kind,c.account_number FROM public.organizations o CROSS JOIN (VALUES
  ('RECEIVABLES','Trade receivables','Asset','1100'),
  ('SUPPLIER_ADVANCES','Supplier advances','Asset','1150'),
  ('INVENTORY','Inventory','Asset','1200'),
  ('TRANSFER_CLEARING','Transfers in transit','Asset','1090'),
  ('PAYABLES','Trade payables','Liability','2100'),
  ('CUSTOMER_ADVANCES','Customer advances','Liability','2150'),
  ('CAPITAL','Owner capital','Equity','3000'),
  ('DRAWINGS','Owner drawings','Equity','3100'),
  ('OPENING_EQUITY','Opening balances','Equity','3900'),
  ('REVIEW','Unclassified adjustments','Review','3950'),
  ('SALES','Sales','Income','4000'),
  ('CASHBOOK_INCOME','Other cash income','Income','4100'),
  ('CASHBOOK_EXPENSE','Operating expenses','Expense','6000'),
  ('COST_OF_SALES','Cost of sales','Expense','5000'),
  ('SUPPLIER_COSTS','Supplier bills without stock','Expense','6100'),
  ('STOCK_USED','Stock used by the shop','Expense','6200'),
  ('INVENTORY_ADJUSTMENTS','Stock count gains and losses','Expense','6250')
) c(code,name,kind,account_number)
UNION ALL
SELECT n.organization_id,'category:'||n.family||':'||n.source_id::text,
  coalesce(c.name,'Archived category'),CASE n.family WHEN '4200' THEN 'Income' ELSE 'Expense' END,n.account_number
FROM private.shop_subaccount_codes n
LEFT JOIN public.categories c ON c.organization_id=n.organization_id AND c.id=n.source_id
WHERE n.family IN ('4200','6300');

CREATE OR REPLACE VIEW private.simple_account_catalog AS
SELECT a.organization_id, a.account_number, a.code AS account_key,
  CASE a.code WHEN 'RECEIVABLES' THEN 'Accounts receivable'
    WHEN 'PAYABLES' THEN 'Accounts payable'
    WHEN 'SUPPLIER_ADVANCES' THEN 'Advances paid'
    WHEN 'CUSTOMER_ADVANCES' THEN 'Advances received'
    WHEN 'SUPPLIER_COSTS' THEN 'Credit expenses'
    WHEN 'SALES' THEN 'Credit sales'
    WHEN 'CASHBOOK_INCOME' THEN 'Cash income'
    WHEN 'CASHBOOK_EXPENSE' THEN 'Cash operating expenses'
    ELSE a.name END AS name,
  a.kind, CASE WHEN a.code LIKE 'money:%' THEN '1010' END AS parent_number,
  CASE WHEN a.code LIKE 'money:%' THEN 'money' ELSE 'control' END AS scope,
  CASE WHEN n.source_id IS NOT NULL THEN coalesce(c.is_active AND
    n.family=CASE c.kind WHEN 'income' THEN '4200' ELSE '6300' END,false)
    ELSE coalesce(m.is_active,true) END AS active, coalesce(m.id,n.source_id) AS source_id
FROM private.shop_chart_of_accounts a
LEFT JOIN public.payment_accounts m ON m.organization_id=a.organization_id AND a.code='money:'||m.id::text
LEFT JOIN private.shop_subaccount_codes n ON n.organization_id=a.organization_id AND n.account_number=a.account_number
  AND n.family IN ('4200','6300')
LEFT JOIN public.categories c ON c.organization_id=n.organization_id AND c.id=n.source_id
UNION ALL
SELECT o.id,'1010','MONEY_CONTROL','Cash & bank','Asset',NULL,'money_control',true,NULL::uuid
FROM public.organizations o
UNION ALL
SELECT c.organization_id,n.account_number,'party:'||c.id::text,c.name,
  CASE c.kind WHEN 'customer' THEN 'Asset' ELSE 'Liability' END,
  n.family,CASE c.kind WHEN 'customer' THEN 'receivable' ELSE 'payable' END,c.active,c.id
FROM public.inventory_parties c
JOIN private.shop_subaccount_codes n ON n.organization_id=c.organization_id
  AND n.family=CASE c.kind WHEN 'customer' THEN '1100' ELSE '2100' END AND n.source_id=c.id;

-- Reuse the existing money, inventory, loan and party source projection.
ALTER VIEW private.shop_accounting_pairs RENAME TO shop_accounting_source_pairs;
CREATE INDEX IF NOT EXISTS audit_log_shop_transaction_time_idx
  ON public.audit_log(organization_id,transaction_id,created_at,id);

-- Historic imports with indistinguishable timestamps cannot be safely assigned to a category.
-- Record these exceptions once; future edits must not retroactively change classification.
CREATE TABLE private.shop_cashbook_category_exceptions (
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  transaction_id uuid NOT NULL REFERENCES public.transactions(id),
  PRIMARY KEY(organization_id,transaction_id)
);
INSERT INTO private.shop_cashbook_category_exceptions
SELECT DISTINCT organization_id,transaction_id FROM public.audit_log
GROUP BY organization_id,transaction_id,created_at HAVING count(*)>1;
REVOKE ALL ON private.shop_cashbook_category_exceptions FROM PUBLIC,anon,authenticated;

CREATE VIEW private.shop_accounting_pairs AS
WITH cash_categories AS (
  SELECT l.organization_id,l.id,
    l.cashbook_posting_kind,
    CASE WHEN conflicting.transaction_id IS NOT NULL THEN NULL
      WHEN l.cashbook_posting_kind IS NOT NULL THEN jsonb_build_object('category_id',l.cashbook_category_id)
      WHEN exact.id IS NOT NULL THEN CASE WHEN l.entry_type='REVERSAL' THEN exact.old_data ELSE exact.new_data END
      WHEN next_change.id IS NOT NULL THEN next_change.old_data
      ELSE to_jsonb(t) END AS snapshot
  FROM public.account_ledger_entries l
  JOIN public.transactions t ON t.organization_id=l.organization_id AND t.id=l.transaction_id
  LEFT JOIN private.shop_cashbook_category_exceptions conflicting
    ON conflicting.organization_id=l.organization_id AND conflicting.transaction_id=l.transaction_id
  LEFT JOIN LATERAL (
    SELECT id,old_data,new_data FROM public.audit_log a
    WHERE a.organization_id=l.organization_id AND a.transaction_id=l.transaction_id
      AND a.created_at=l.created_at AND a.action IN ('edit','void','restore')
    ORDER BY id LIMIT 1
  ) exact ON l.cashbook_posting_kind IS NULL
  LEFT JOIN LATERAL (
    SELECT id,old_data FROM public.audit_log a
    WHERE a.organization_id=l.organization_id AND a.transaction_id=l.transaction_id
      AND a.created_at>l.created_at AND a.action IN ('edit','void','restore')
    ORDER BY created_at,id LIMIT 1
  ) next_change ON l.cashbook_posting_kind IS NULL AND exact.id IS NULL
), category_changes AS (
  SELECT a.*,CASE a.old_data->>'type' WHEN 'income' THEN '4200' ELSE '6300' END AS family,
    CASE a.old_data->>'type' WHEN 'income' THEN 'CASHBOOK_INCOME' ELSE 'CASHBOOK_EXPENSE' END AS fallback
  FROM public.audit_log a
  WHERE a.action='edit' AND a.old_data->>'type' IN ('income','expense')
    AND a.old_data->>'status'='active' AND a.new_data->>'status'='active'
    AND a.old_data->>'account_posted'='true'
    AND a.old_data->>'type'=a.new_data->>'type'
    AND a.old_data->>'amount_paisa'=a.new_data->>'amount_paisa'
    AND a.old_data->>'account_id'=a.new_data->>'account_id'
    AND a.old_data->>'business_date'=a.new_data->>'business_date'
    AND a.old_data->>'adjustment_dir' IS NOT DISTINCT FROM a.new_data->>'adjustment_dir'
    AND a.old_data->>'category_id' IS DISTINCT FROM a.new_data->>'category_id'
    AND NOT EXISTS (SELECT 1 FROM private.shop_cashbook_category_exceptions h WHERE h.organization_id=a.organization_id AND h.transaction_id=a.transaction_id)
), reclassifications AS (
  SELECT a.*,coalesce('category:'||old_code.family||':'||old_code.source_id::text,a.fallback) AS old_code,
    coalesce('category:'||new_code.family||':'||new_code.source_id::text,a.fallback) AS new_code
  FROM category_changes a
  LEFT JOIN private.shop_subaccount_codes old_code ON old_code.organization_id=a.organization_id
    AND old_code.family=a.family AND old_code.source_id::text=a.old_data->>'category_id'
  LEFT JOIN private.shop_subaccount_codes new_code ON new_code.organization_id=a.organization_id
    AND new_code.family=a.family AND new_code.source_id::text=a.new_data->>'category_id'
), classified_pairs AS (
SELECT p.organization_id,p.id,p.business_date,p.source_id,p.source,p.description,p.party_id,p.debit_code,
  CASE c.cashbook_posting_kind WHEN 'income' THEN 'CASHBOOK_INCOME' WHEN 'expense' THEN 'CASHBOOK_EXPENSE'
    WHEN 'capital_in' THEN 'CAPITAL' WHEN 'investment' THEN 'CAPITAL' WHEN 'withdrawal' THEN 'DRAWINGS'
    ELSE p.credit_code END AS credit_code,
  p.signed_minor,p.recorded_at,p.event_order,p.document_order,c.snapshot
FROM private.shop_accounting_source_pairs p
LEFT JOIN cash_categories c ON c.organization_id=p.organization_id AND p.id='cash:'||c.id::text
)
SELECT p.organization_id,p.id,p.business_date,p.source_id,p.source,p.description,p.party_id,p.debit_code,
  coalesce('category:'||n.family||':'||n.source_id::text,p.credit_code) AS credit_code,
  p.signed_minor,p.recorded_at,p.event_order,p.document_order
FROM classified_pairs p
LEFT JOIN private.shop_subaccount_codes n ON n.organization_id=p.organization_id
  AND n.family=CASE p.credit_code WHEN 'CASHBOOK_INCOME' THEN '4200' WHEN 'CASHBOOK_EXPENSE' THEN '6300' END
  AND n.source_id::text=p.snapshot->>'category_id'
UNION ALL
SELECT a.organization_id,'category-edit:'||a.id::text,(a.old_data->>'business_date')::date,a.transaction_id,
  'Cashbook','Category correction',NULL::uuid,
  CASE a.family WHEN '4200' THEN a.old_code ELSE a.new_code END,
  CASE a.family WHEN '4200' THEN a.new_code ELSE a.old_code END,
  (a.old_data->>'amount_paisa')::numeric,a.created_at,35,0::bigint
FROM reclassifications a WHERE a.old_code<>a.new_code;

-- Rebind the existing journal to the enhanced projection.
CREATE OR REPLACE VIEW private.shop_accounting_journal AS
SELECT organization_id,id,business_date,source_id,source,description,party_id,
       CASE WHEN signed_minor>0 THEN debit_code ELSE credit_code END AS debit_code,
       CASE WHEN signed_minor>0 THEN credit_code ELSE debit_code END AS credit_code,
       abs(signed_minor) AS amount_minor,recorded_at,event_order,document_order
FROM private.shop_accounting_pairs WHERE signed_minor<>0;
REVOKE ALL ON private.shop_accounting_pairs FROM PUBLIC,anon,authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
