BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- The original posting RPCs and stored minor units are the source of these pairs.
-- A negative amount reverses the pair. It never changes the original source.
CREATE VIEW private.shop_accounting_pairs AS
WITH cash_postings AS NOT MATERIALIZED (
  SELECT l.*, t.raw_text,CASE WHEN l.entry_type='REVERSAL' THEN original.kind ELSE l.entry_type END AS posting_kind,
         d.kind AS inventory_kind,
         coalesce(d.party_id,p.party_id) AS party_id, c.kind AS party_kind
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
       WHEN d.kind='OPENING' THEN 'OPENING_EQUITY' ELSE 'SUPPLIER_COSTS' END,
  CASE WHEN d.party_kind='vendor' THEN 'PAYABLES'
       WHEN d.kind='OPENING' THEN 'OPENING_EQUITY' ELSE 'SALES' END,
  d.amount_minor*e.sign,CASE WHEN e.event='original' THEN d.created_at ELSE d.voided_at END,20,0
FROM party_documents d
CROSS JOIN LATERAL (VALUES ('original',1,d.business_date),('cancel',-1,d.voided_on)) e(event,sign,event_date)
CROSS JOIN LATERAL (SELECT e.event_date AS business_date) direction
WHERE direction.business_date IS NOT NULL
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

CREATE VIEW private.shop_accounting_journal AS
SELECT organization_id,id,business_date,source_id,source,description,party_id,
       CASE WHEN signed_minor>0 THEN debit_code ELSE credit_code END AS debit_code,
       CASE WHEN signed_minor>0 THEN credit_code ELSE debit_code END AS credit_code,
       abs(signed_minor) AS amount_minor,recorded_at,event_order,document_order
FROM private.shop_accounting_pairs WHERE signed_minor<>0;

CREATE VIEW private.shop_accounting_lines AS
SELECT j.*,a.account_code,a.debit_minor,a.credit_minor
FROM private.shop_accounting_journal j
CROSS JOIN LATERAL (VALUES (debit_code,amount_minor,0::numeric),(credit_code,0,amount_minor))
  a(account_code,debit_minor,credit_minor);

REVOKE ALL ON private.shop_accounting_pairs,private.shop_accounting_journal,private.shop_accounting_lines
  FROM PUBLIC,anon,authenticated;

COMMIT;

