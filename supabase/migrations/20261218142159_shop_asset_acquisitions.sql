-- Preserve existing cash and supplier source contracts while classifying acquisitions.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

ALTER TABLE public.party_documents ADD COLUMN fixed_asset boolean NOT NULL DEFAULT false,
  ADD CHECK (NOT fixed_asset OR (kind='BILL' AND credit_workspace));
ALTER TABLE public.transactions ADD CHECK (type<>'asset_purchase' OR category_id IS NULL);
ALTER TABLE public.transaction_drafts ADD CHECK (type<>'asset_purchase' OR category_id IS NULL);
ALTER TABLE public.account_ledger_entries
  DROP CONSTRAINT account_ledger_entries_entry_type_check,
  ADD CONSTRAINT account_ledger_entries_entry_type_check CHECK (entry_type IN (
    'OPENING_BALANCE','INCOME','EXPENSE','CAPITAL','INVESTMENT','WITHDRAWAL','ADJUSTMENT','TRANSFER_IN','TRANSFER_OUT','REVERSAL',
    'INVENTORY_RECEIPT','INVENTORY_PAYMENT','CUSTOMER_RECEIPT','SUPPLIER_PAYMENT','PARTY_REVERSAL','LOAN_LENT','LOAN_BORROWED','LOAN_REVERSAL',
    'ASSET_PURCHASE'));

CREATE OR REPLACE FUNCTION private.ledger_transaction_delta(
  transaction_type public.transaction_type,amount_paisa bigint,adjustment_dir public.adjustment_direction
) RETURNS bigint LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
  CASE transaction_type
    WHEN 'income','capital_in','investment' THEN RETURN amount_paisa;
    WHEN 'expense','withdrawal','asset_purchase' THEN RETURN -amount_paisa;
    WHEN 'adjustment' THEN
      IF adjustment_dir='in' THEN RETURN amount_paisa; END IF;
      IF adjustment_dir='out' THEN RETURN -amount_paisa; END IF;
      RAISE EXCEPTION 'Adjustment direction is required';
    ELSE RAISE EXCEPTION 'Unsupported account transaction type';
  END CASE;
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
  ('FIXED_ASSETS','Machinery and equipment','Asset','1500'),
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

CREATE OR REPLACE VIEW private.shop_accounting_source_pairs AS
WITH cash_postings AS NOT MATERIALIZED (
  SELECT l.*, t.raw_text,CASE WHEN l.entry_type='REVERSAL' THEN original.kind ELSE l.entry_type END AS posting_kind,
         d.kind AS inventory_kind,
         coalesce(d.party_id,p.party_id,loan.party_id) AS party_id, c.kind AS party_kind, loan.kind AS loan_kind
  FROM public.account_ledger_entries l
  LEFT JOIN public.transactions t ON t.organization_id=l.organization_id AND t.id=l.transaction_id
  LEFT JOIN LATERAL (
    SELECT CASE WHEN count(DISTINCT candidates.entry_type)=1 THEN min(candidates.entry_type) END AS kind
    FROM (
      SELECT prior.entry_type FROM public.account_ledger_entries prior
      WHERE prior.organization_id=l.organization_id AND prior.transaction_id=l.transaction_id
        AND prior.account_id=l.account_id AND prior.amount_paisa= -l.amount_paisa AND prior.entry_type<>'REVERSAL'
        AND prior.created_at<=l.created_at
      ORDER BY prior.created_at DESC FETCH FIRST 1 ROW WITH TIES
    ) candidates
  ) original ON l.entry_type='REVERSAL' AND l.transaction_id IS NOT NULL
  LEFT JOIN public.inventory_payments ip ON ip.organization_id=l.organization_id AND ip.id=l.inventory_payment_id
  LEFT JOIN public.inventory_documents d ON d.organization_id=ip.organization_id AND d.id=ip.document_id
  LEFT JOIN public.party_payments p ON p.organization_id=l.organization_id AND p.id=l.party_payment_id
  LEFT JOIN public.party_documents loan ON loan.organization_id=l.organization_id AND loan.id=l.party_document_id
  LEFT JOIN public.inventory_parties c ON c.organization_id=l.organization_id AND c.id=coalesce(p.party_id,loan.party_id)
), paired_transfers AS (
  SELECT organization_id,transfer_id,business_date,created_at,entry_type='REVERSAL' AS reversed,
    min(account_id::text) FILTER(WHERE amount_paisa>0) AS debit_account,
    min(account_id::text) FILTER(WHERE amount_paisa<0) AS credit_account,
    max(abs(amount_paisa)) AS amount
  FROM cash_postings WHERE transfer_id IS NOT NULL
  GROUP BY organization_id,transfer_id,business_date,created_at,(entry_type='REVERSAL')
  HAVING count(*)=2 AND sum(amount_paisa)=0
), stock_values AS (
  SELECT l.organization_id,l.document_id,sum(m.value_change_paisa) AS value_change
  FROM public.inventory_lines l
  JOIN public.inventory_movements m ON m.organization_id=l.organization_id AND m.line_id=l.id
  WHERE m.reverses_movement_id IS NULL GROUP BY l.organization_id,l.document_id
), stock_source AS (
  SELECT d.organization_id,d.id,CASE WHEN d.kind='count' AND d.request_data->>'kind'='use' THEN 'use' ELSE d.kind END AS kind,
    d.business_date,d.party_id,d.document_number,
    coalesce(d.reference,'#'||d.document_number::text) AS reference,
    d.total_paisa,d.cogs_paisa,coalesce(s.value_change,0) AS value_change
  FROM public.inventory_documents d
  LEFT JOIN stock_values s ON s.organization_id=d.organization_id AND s.document_id=d.id
), stock_events AS (
  SELECT s.*, s.id AS event_id, 1 AS direction, s.business_date AS event_date, s.business_date::timestamp AT TIME ZONE 'UTC' AS recorded_at
  FROM stock_source s
  UNION ALL
  SELECT s.*, r.id, -1, r.business_date, r.created_at
  FROM stock_source s
  JOIN public.inventory_document_reversals r ON r.organization_id=s.organization_id AND r.document_id=s.id
), party_documents AS (
  SELECT d.*,c.kind AS party_kind,events.business_date AS voided_on
  FROM public.party_documents d
  JOIN public.inventory_parties c ON c.organization_id=d.organization_id AND c.id=d.party_id
  LEFT JOIN private.shop_party_event_dates events ON events.organization_id=d.organization_id
    AND events.source_id=d.id AND events.event='document_void'
), allocation_history AS (
  SELECT a.*, c.kind, applied.business_date AS applied_on,
    CASE WHEN payment_void.business_date IS NULL OR a.voided_at<=p.voided_at
      THEN unapplied.business_date ELSE payment_void.business_date END AS unapplied_on,
    least(a.voided_at,p.voided_at) AS unapplied_at
  FROM public.party_allocations a
  JOIN public.party_payments p ON p.organization_id=a.organization_id AND p.id=a.payment_id
  JOIN public.inventory_parties c ON c.organization_id=a.organization_id AND c.id=a.party_id
  JOIN private.shop_party_event_dates applied ON applied.organization_id=a.organization_id
    AND applied.source_id=a.id AND applied.event='allocate'
  LEFT JOIN private.shop_party_event_dates unapplied ON unapplied.organization_id=a.organization_id
    AND unapplied.source_id=a.id AND unapplied.event='unallocate'
  LEFT JOIN private.shop_party_event_dates payment_void ON payment_void.organization_id=p.organization_id
    AND payment_void.source_id=p.id AND payment_void.event='payment_void'
)
SELECT l.organization_id, 'cash:'||l.id::text AS id, l.business_date,
  coalesce(l.transaction_id,l.inventory_payment_id,l.party_payment_id,l.party_document_id,l.transfer_id,l.id) AS source_id,
  CASE WHEN l.transfer_id IS NOT NULL THEN 'Transfer' WHEN l.inventory_payment_id IS NOT NULL THEN 'Stock settlement'
    WHEN l.party_document_id IS NOT NULL THEN 'Loan principal' WHEN l.party_payment_id IS NOT NULL THEN 'Party settlement' ELSE 'Cashbook' END AS source,
  CASE WHEN l.entry_type='LOAN_REVERSAL' THEN 'Loan cancellation'
    WHEN l.entry_type='LOAN_LENT' THEN 'Cash lent' WHEN l.entry_type='LOAN_BORROWED' THEN 'Cash borrowed'
    WHEN l.entry_type IN ('REVERSAL','PARTY_REVERSAL') THEN 'Reversal' || coalesce(' · '||l.raw_text,'')
    ELSE coalesce(l.raw_text,initcap(replace(lower(l.entry_type),'_',' '))) END AS description,
  l.party_id, 'money:'||l.account_id::text AS debit_code,
  CASE
    WHEN l.transfer_id IS NOT NULL THEN 'TRANSFER_CLEARING'
    WHEN l.inventory_kind='sale' THEN 'RECEIVABLES'
    WHEN l.inventory_kind='purchase' THEN 'PAYABLES'
    WHEN l.loan_kind='LOAN' AND l.party_kind='customer' THEN 'RECEIVABLES'
    WHEN l.loan_kind='LOAN' AND l.party_kind='vendor' THEN 'PAYABLES'
    WHEN l.party_kind='customer' THEN 'CUSTOMER_ADVANCES'
    WHEN l.party_kind='vendor' THEN 'SUPPLIER_ADVANCES'
    WHEN l.cashbook_posting_kind::text='asset_purchase' THEN 'FIXED_ASSETS'
    WHEN l.entry_type='OPENING_BALANCE' THEN 'OPENING_EQUITY'
    WHEN l.posting_kind='INCOME' THEN 'CASHBOOK_INCOME'
    WHEN l.posting_kind='EXPENSE' THEN 'CASHBOOK_EXPENSE'
    WHEN l.posting_kind IN ('CAPITAL','INVESTMENT') THEN 'CAPITAL'
    WHEN l.posting_kind='WITHDRAWAL' THEN 'DRAWINGS'
    ELSE 'REVIEW'
  END AS credit_code, l.amount_paisa::numeric AS signed_minor, l.created_at AS recorded_at,
  30 AS event_order, 0::bigint AS document_order
FROM cash_postings l
WHERE NOT EXISTS (
  SELECT 1 FROM paired_transfers t
  WHERE t.organization_id=l.organization_id AND t.transfer_id=l.transfer_id AND t.business_date=l.business_date
    AND t.created_at=l.created_at AND t.reversed=(l.entry_type='REVERSAL')
)
UNION ALL
SELECT t.organization_id,'transfer:'||t.transfer_id||':'||t.created_at||':'||t.reversed,t.business_date,
  t.transfer_id,'Transfer',CASE WHEN t.reversed THEN 'Transfer reversal' ELSE 'Account transfer' END,
  NULL::uuid,'money:'||t.debit_account,'money:'||t.credit_account,t.amount,t.created_at,30,0
FROM paired_transfers t
UNION ALL
SELECT s.organization_id,'inventory:'||s.event_id||':'||leg.code,s.event_date,s.event_id,'Inventory',
  CASE WHEN s.direction=1 THEN s.reference ELSE 'Reversal · '||s.reference END,s.party_id,
  leg.debit_code,leg.credit_code,leg.amount*s.direction,s.recorded_at,20,s.document_number
FROM stock_events s
CROSS JOIN LATERAL (VALUES
  ('trade',CASE WHEN s.kind='sale' THEN 'RECEIVABLES' ELSE 'INVENTORY' END,
    CASE WHEN s.kind='sale' THEN 'SALES' ELSE 'PAYABLES' END,CASE WHEN s.kind IN ('sale','purchase') THEN s.total_paisa ELSE 0 END),
  ('cost','COST_OF_SALES','INVENTORY',CASE WHEN s.kind='sale' THEN s.cogs_paisa ELSE 0 END),
  ('use','STOCK_USED','INVENTORY',CASE WHEN s.kind='use' THEN s.cogs_paisa ELSE 0 END),
  ('opening','INVENTORY','OPENING_EQUITY',CASE WHEN s.kind='opening' THEN s.value_change ELSE 0 END),
  ('count','INVENTORY','INVENTORY_ADJUSTMENTS',CASE WHEN s.kind='count' THEN s.value_change ELSE 0 END)
) leg(code,debit_code,credit_code,amount) WHERE leg.amount<>0
UNION ALL
SELECT d.organization_id,'credit:'||d.id||':'||e.event,direction.business_date,d.id,'Credit book',
  CASE WHEN e.event='original' THEN coalesce(nullif(d.reference,''),initcap(lower(d.kind)))
       ELSE 'Cancellation · '||coalesce(nullif(d.reference,''),initcap(lower(d.kind))) END,d.party_id,
  CASE WHEN d.party_kind='customer' THEN 'RECEIVABLES'
       WHEN d.kind='OPENING' THEN 'OPENING_EQUITY' WHEN d.fixed_asset THEN 'FIXED_ASSETS' ELSE 'SUPPLIER_COSTS' END,
  CASE WHEN d.party_kind='vendor' THEN 'PAYABLES'
       WHEN d.kind='OPENING' THEN 'OPENING_EQUITY' ELSE 'SALES' END,
  d.amount_minor*e.sign,CASE WHEN e.event='original' THEN d.created_at ELSE d.voided_at END,20,0
FROM party_documents d
CROSS JOIN LATERAL (VALUES ('original',1,d.business_date),('cancel',-1,d.voided_on)) e(event,sign,event_date)
CROSS JOIN LATERAL (SELECT e.event_date AS business_date) direction
WHERE direction.business_date IS NOT NULL AND d.kind<>'LOAN'
UNION ALL
SELECT p.organization_id,'advance:'||p.id||':'||e.event,e.business_date,p.id,'Credit book',
  CASE WHEN e.event='original' THEN 'Opening advance' ELSE 'Opening advance cancellation' END,p.party_id,
  CASE WHEN c.kind='customer' THEN 'OPENING_EQUITY' ELSE 'SUPPLIER_ADVANCES' END,
  CASE WHEN c.kind='customer' THEN 'CUSTOMER_ADVANCES' ELSE 'OPENING_EQUITY' END,p.amount_minor*e.sign,
  CASE WHEN e.event='original' THEN p.created_at ELSE p.voided_at END,10,0
FROM public.party_payments p
JOIN public.inventory_parties c ON c.organization_id=p.organization_id AND c.id=p.party_id
LEFT JOIN private.shop_party_event_dates events ON events.organization_id=p.organization_id
  AND events.source_id=p.id AND events.event='payment_void'
CROSS JOIN LATERAL (VALUES ('original',1,p.business_date),('cancel',-1,events.business_date)) e(event,sign,business_date)
WHERE p.opening AND e.business_date IS NOT NULL
UNION ALL
SELECT a.organization_id,'allocation:'||a.id||':'||e.event,e.business_date,a.id,'Credit book',
  CASE WHEN e.event='original' THEN 'Advance applied' ELSE 'Advance unapplied' END,a.party_id,
  CASE WHEN a.kind='customer' THEN 'CUSTOMER_ADVANCES' ELSE 'PAYABLES' END,
  CASE WHEN a.kind='customer' THEN 'RECEIVABLES' ELSE 'SUPPLIER_ADVANCES' END,a.amount_minor*e.sign,
  CASE WHEN e.event='original' THEN a.created_at ELSE a.unapplied_at END,CASE WHEN e.event='original' THEN 40 ELSE 25 END,0
FROM allocation_history a
CROSS JOIN LATERAL (VALUES ('original',1,a.applied_on),('cancel',-1,a.unapplied_on)) e(event,sign,business_date)
WHERE e.business_date IS NOT NULL;
COMMIT;
