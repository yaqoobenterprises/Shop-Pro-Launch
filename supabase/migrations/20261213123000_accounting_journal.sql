BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- The original posting RPCs and stored minor units are the source of these pairs.
-- A negative amount reverses the pair. It never changes the original source.
CREATE VIEW private.shop_accounting_pairs AS
WITH cash_postings AS (
  SELECT l.*, t.raw_text, t.type::text AS transaction_kind, d.kind AS inventory_kind,
         coalesce(d.party_id,p.party_id) AS party_id, c.kind AS party_kind
  FROM public.account_ledger_entries l
  LEFT JOIN public.transactions t ON t.organization_id=l.organization_id AND t.id=l.transaction_id
  LEFT JOIN public.inventory_payments ip ON ip.organization_id=l.organization_id AND ip.id=l.inventory_payment_id
  LEFT JOIN public.inventory_documents d ON d.organization_id=ip.organization_id AND d.id=ip.document_id
  LEFT JOIN public.party_payments p ON p.organization_id=l.organization_id AND p.id=l.party_payment_id
  LEFT JOIN public.inventory_parties c ON c.organization_id=p.organization_id AND c.id=p.party_id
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
  SELECT d.organization_id,d.id,d.kind,d.business_date,d.party_id,d.document_number,
    coalesce(d.reference,'#'||d.document_number::text) AS reference,
    d.total_paisa,d.cogs_paisa,coalesce(s.value_change,0) AS value_change
  FROM public.inventory_documents d
  LEFT JOIN stock_values s ON s.organization_id=d.organization_id AND s.document_id=d.id
), stock_events AS (
  SELECT s.*, s.id AS event_id, 1 AS direction, s.business_date AS event_date
  FROM stock_source s
  UNION ALL
  SELECT s.*, r.id, -1, r.business_date
  FROM stock_source s
  JOIN public.inventory_document_reversals r ON r.organization_id=s.organization_id AND r.document_id=s.id
), party_documents AS (
  SELECT d.*,c.kind AS party_kind,o.timezone
  FROM public.party_documents d
  JOIN public.inventory_parties c ON c.organization_id=d.organization_id AND c.id=d.party_id
  JOIN public.organizations o ON o.id=d.organization_id
), allocation_history AS (
  SELECT a.*, c.kind, 
    CASE WHEN a.created_at=p.created_at THEN p.business_date
      ELSE (a.created_at AT TIME ZONE coalesce(nullif(o.timezone,''),'Asia/Karachi'))::date END AS applied_on,
    (least(a.voided_at,p.voided_at) AT TIME ZONE coalesce(nullif(o.timezone,''),'Asia/Karachi'))::date AS unapplied_on
  FROM public.party_allocations a
  JOIN public.party_payments p ON p.organization_id=a.organization_id AND p.id=a.payment_id
  JOIN public.inventory_parties c ON c.organization_id=a.organization_id AND c.id=a.party_id
  JOIN public.organizations o ON o.id=a.organization_id
)
SELECT l.organization_id, 'cash:'||l.id::text AS id, l.business_date,
  coalesce(l.transaction_id,l.inventory_payment_id,l.party_payment_id,l.transfer_id,l.id) AS source_id,
  CASE WHEN l.transfer_id IS NOT NULL THEN 'Transfer' WHEN l.inventory_payment_id IS NOT NULL THEN 'Stock settlement'
    WHEN l.party_payment_id IS NOT NULL THEN 'Party settlement' ELSE 'Cashbook' END AS source,
  CASE WHEN l.entry_type IN ('REVERSAL','PARTY_REVERSAL') THEN 'Reversal' || coalesce(' · '||l.raw_text,'')
    ELSE coalesce(l.raw_text,initcap(replace(lower(l.entry_type),'_',' '))) END AS description,
  l.party_id, 'money:'||l.account_id::text AS debit_code,
  CASE
    WHEN l.transfer_id IS NOT NULL THEN 'TRANSFER_CLEARING'
    WHEN l.inventory_kind='sale' THEN 'RECEIVABLES'
    WHEN l.inventory_kind='purchase' THEN 'PAYABLES'
    WHEN l.party_kind='customer' THEN 'CUSTOMER_ADVANCES'
    WHEN l.party_kind='vendor' THEN 'SUPPLIER_ADVANCES'
    WHEN l.entry_type='OPENING_BALANCE' THEN 'OPENING_EQUITY'
    WHEN coalesce(l.transaction_kind,lower(l.entry_type))='income' THEN 'CASHBOOK_INCOME'
    WHEN coalesce(l.transaction_kind,lower(l.entry_type))='expense' THEN 'CASHBOOK_EXPENSE'
    WHEN coalesce(l.transaction_kind,lower(l.entry_type)) IN ('capital_in','capital') THEN 'CAPITAL'
    WHEN coalesce(l.transaction_kind,lower(l.entry_type))='withdrawal' THEN 'DRAWINGS'
    WHEN coalesce(l.transaction_kind,lower(l.entry_type))='investment' THEN 'INVESTMENTS'
    ELSE 'REVIEW'
  END AS credit_code, l.amount_paisa::numeric AS signed_minor
FROM cash_postings l
WHERE NOT EXISTS (
  SELECT 1 FROM paired_transfers t
  WHERE t.organization_id=l.organization_id AND t.transfer_id=l.transfer_id AND t.business_date=l.business_date
    AND t.created_at=l.created_at AND t.reversed=(l.entry_type='REVERSAL')
)
UNION ALL
SELECT t.organization_id,'transfer:'||t.transfer_id||':'||t.created_at||':'||t.reversed,t.business_date,
  t.transfer_id,'Transfer',CASE WHEN t.reversed THEN 'Transfer reversal' ELSE 'Account transfer' END,
  NULL::uuid,'money:'||t.debit_account,'money:'||t.credit_account,t.amount
FROM paired_transfers t
UNION ALL
SELECT s.organization_id,'inventory:'||s.event_id||':'||leg.code,s.event_date,s.event_id,'Inventory',
  CASE WHEN s.direction=1 THEN s.reference ELSE 'Reversal · '||s.reference END,s.party_id,
  leg.debit_code,leg.credit_code,leg.amount*s.direction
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
       WHEN d.kind='OPENING' THEN 'OPENING_EQUITY' ELSE 'SUPPLIER_COSTS' END,
  CASE WHEN d.party_kind='vendor' THEN 'PAYABLES'
       WHEN d.kind='OPENING' THEN 'OPENING_EQUITY' ELSE 'SALES' END,
  d.amount_minor*e.sign
FROM party_documents d
CROSS JOIN LATERAL (VALUES ('original',1,d.business_date),('cancel',-1,
  (d.voided_at AT TIME ZONE coalesce(nullif(d.timezone,''),'Asia/Karachi'))::date)) e(event,sign,event_date)
CROSS JOIN LATERAL (SELECT e.event_date AS business_date) direction
WHERE direction.business_date IS NOT NULL
UNION ALL
SELECT p.organization_id,'advance:'||p.id||':'||e.event,e.business_date,p.id,'Credit book',
  CASE WHEN e.event='original' THEN 'Opening advance' ELSE 'Opening advance cancellation' END,p.party_id,
  CASE WHEN c.kind='customer' THEN 'OPENING_EQUITY' ELSE 'SUPPLIER_ADVANCES' END,
  CASE WHEN c.kind='customer' THEN 'CUSTOMER_ADVANCES' ELSE 'OPENING_EQUITY' END,p.amount_minor*e.sign
FROM public.party_payments p
JOIN public.inventory_parties c ON c.organization_id=p.organization_id AND c.id=p.party_id
JOIN public.organizations o ON o.id=p.organization_id
CROSS JOIN LATERAL (VALUES ('original',1,p.business_date),('cancel',-1,
  (p.voided_at AT TIME ZONE coalesce(nullif(o.timezone,''),'Asia/Karachi'))::date)) e(event,sign,business_date)
WHERE p.opening AND e.business_date IS NOT NULL
UNION ALL
SELECT a.organization_id,'allocation:'||a.id||':'||e.event,e.business_date,a.id,'Credit book',
  CASE WHEN e.event='original' THEN 'Advance applied' ELSE 'Advance unapplied' END,a.party_id,
  CASE WHEN a.kind='customer' THEN 'CUSTOMER_ADVANCES' ELSE 'PAYABLES' END,
  CASE WHEN a.kind='customer' THEN 'RECEIVABLES' ELSE 'SUPPLIER_ADVANCES' END,a.amount_minor*e.sign
FROM allocation_history a
CROSS JOIN LATERAL (VALUES ('original',1,a.applied_on),('cancel',-1,a.unapplied_on)) e(event,sign,business_date)
WHERE e.business_date IS NOT NULL;

CREATE VIEW private.shop_accounting_journal AS
SELECT organization_id,id,business_date,source_id,source,description,party_id,
       CASE WHEN signed_minor>0 THEN debit_code ELSE credit_code END AS debit_code,
       CASE WHEN signed_minor>0 THEN credit_code ELSE debit_code END AS credit_code,
       abs(signed_minor) AS amount_minor
FROM private.shop_accounting_pairs WHERE signed_minor<>0;

CREATE VIEW private.shop_accounting_lines AS
SELECT j.*,a.account_code,a.debit_minor,a.credit_minor
FROM private.shop_accounting_journal j
CROSS JOIN LATERAL (VALUES (debit_code,amount_minor,0::numeric),(credit_code,0,amount_minor))
  a(account_code,debit_minor,credit_minor);

REVOKE ALL ON private.shop_accounting_pairs,private.shop_accounting_journal,private.shop_accounting_lines
  FROM PUBLIC,anon,authenticated;

COMMIT;

