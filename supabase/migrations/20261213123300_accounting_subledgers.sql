BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.shop_subledger_read(shop uuid, contact_id uuid, filters jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.inventory_parties; control_code text; advance_code text; account_number text;
  multiplier integer; start_day date; end_day date; count_rows integer; result jsonb;
BEGIN
  IF private.party_role(shop) IS NULL THEN RAISE EXCEPTION 'Owner or manager access required' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.inventory_parties p WHERE p.organization_id=shop AND p.id=contact_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Customer or supplier not found' USING ERRCODE='22023'; END IF;
  start_day:=coalesce((filters->>'from')::date,'0001-01-01'::date);
  end_day:=coalesce((filters->>'to')::date,private.inventory_today(shop));
  IF start_day>end_day OR end_day>private.inventory_today(shop) THEN
    RAISE EXCEPTION 'Choose a valid statement period' USING ERRCODE='22023';
  END IF;
  control_code:=CASE c.kind WHEN 'customer' THEN 'RECEIVABLES' ELSE 'PAYABLES' END;
  advance_code:=CASE c.kind WHEN 'customer' THEN 'CUSTOMER_ADVANCES' ELSE 'SUPPLIER_ADVANCES' END;
  multiplier:=CASE c.kind WHEN 'customer' THEN 1 ELSE -1 END;
  SELECT n.account_number INTO STRICT account_number FROM private.shop_subaccount_codes n
  WHERE n.organization_id=shop AND n.source_id=contact_id AND n.family=CASE c.kind WHEN 'customer' THEN '1100' ELSE '2100' END;

  WITH movement AS (
    SELECT j.*,
      j.amount_minor*multiplier*(CASE WHEN j.debit_code=control_code THEN 1 WHEN j.credit_code=control_code THEN -1 ELSE 0 END) AS due_delta,
      j.amount_minor*multiplier*(CASE WHEN j.credit_code=advance_code THEN 1 WHEN j.debit_code=advance_code THEN -1 ELSE 0 END) AS advance_delta,
      j.amount_minor*multiplier*(CASE WHEN j.debit_code LIKE 'money:%' THEN 1 WHEN j.credit_code LIKE 'money:%' THEN -1 ELSE 0 END) AS cash_delta
    FROM private.shop_accounting_journal j WHERE j.organization_id=shop AND j.party_id=contact_id AND j.business_date<=end_day
      AND (control_code IN (j.debit_code,j.credit_code) OR advance_code IN (j.debit_code,j.credit_code))
  ), balances AS (
    SELECT m.*,
      sum(m.due_delta) OVER chronological AS running_due,
      sum(m.advance_delta) OVER chronological AS running_advance
    FROM movement m WINDOW chronological AS
      (ORDER BY business_date,recorded_at,event_order,document_order,id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
  ), bounded AS (
    SELECT b.* FROM balances b
    WHERE b.business_date>=start_day AND (filters->'after' IS NULL OR
      (b.business_date,b.recorded_at,b.event_order,b.document_order,b.id)<(
        (filters->'after'->>'date')::date,(filters->'after'->>'recordedAt')::timestamptz,
        (filters->'after'->>'eventOrder')::integer,(filters->'after'->>'documentOrder')::bigint,filters->'after'->>'id'))
    ORDER BY b.business_date DESC,b.recorded_at DESC,b.event_order DESC,b.document_order DESC,b.id DESC LIMIT 101
  ), details AS (
    SELECT b.*,
      coalesce(stock.id,legacy_doc.document_id,allocation.inventory_document_id,reversal.document_id) AS stock_document_id,
      coalesce(credit_doc.id,allocation.document_id) AS credit_document_id,
      coalesce(party_payment.id,allocation.payment_id) AS party_payment_id,
      coalesce(stock.reference,allocation_stock.reference,credit_doc.reference,allocation_credit.reference,party_payment.reference) AS reference,
      coalesce(
        CASE WHEN b.cash_delta<0 THEN party_payment.void_reason END,
        CASE WHEN b.id LIKE 'allocation:%:cancel' THEN coalesce(allocation.void_reason,allocation_payment.void_reason) END,
        reversal.reason,legacy_doc.reversal_reason,stock.note,credit_doc.note,party_payment.note
      ) AS note,
      money.name AS account_name,
      coalesce(stock.due_date,credit_doc.due_date) AS due_date,
      CASE WHEN reversal.id IS NOT NULL OR b.id LIKE '%:cancel' OR legacy_doc.reverses_payment_id IS NOT NULL OR b.source='Party settlement' AND b.cash_delta<0 THEN 'Reversal'
        WHEN stock.reversal_id IS NOT NULL OR credit_doc.voided_at IS NOT NULL OR party_payment.voided_at IS NOT NULL OR legacy_reversal.id IS NOT NULL THEN 'Reversed'
        WHEN stock.id IS NOT NULL OR credit_doc.id IS NOT NULL THEN
          CASE WHEN coalesce(stock.due_paisa,credit_doc.remaining_minor)=0 THEN 'Settled'
            WHEN coalesce(stock.due_date,credit_doc.due_date)<private.inventory_today(shop) THEN 'Overdue'
            WHEN coalesce(stock.due_paisa,credit_doc.remaining_minor)<coalesce(stock.total_paisa,credit_doc.amount_minor) THEN 'Partly settled' ELSE 'Open' END
        WHEN party_payment.id IS NOT NULL THEN CASE WHEN party_payment.remaining_minor>0 THEN 'Advance available' ELSE 'Applied' END
        WHEN legacy_doc.id IS NOT NULL OR allocation.id IS NOT NULL THEN 'Applied'
        ELSE 'Posted' END AS status,
      row_number() OVER(ORDER BY b.business_date DESC,b.recorded_at DESC,b.event_order DESC,b.document_order DESC,b.id DESC) AS row_order
    FROM bounded b
    LEFT JOIN public.inventory_document_balances stock ON stock.organization_id=shop AND stock.id=b.source_id AND b.id LIKE 'inventory:%'
    LEFT JOIN public.inventory_document_reversals reversal ON reversal.organization_id=shop AND reversal.id=b.source_id AND b.id LIKE 'inventory:%'
    LEFT JOIN private.party_document_balances credit_doc ON credit_doc.organization_id=shop AND credit_doc.id=b.source_id AND b.id LIKE 'credit:%' AND NOT credit_doc.stock_linked
    LEFT JOIN public.inventory_payments legacy_doc ON legacy_doc.organization_id=shop AND legacy_doc.id=b.source_id AND b.source='Stock settlement'
    LEFT JOIN public.inventory_payments legacy_reversal ON legacy_reversal.organization_id=shop AND legacy_reversal.reverses_payment_id=legacy_doc.id
    LEFT JOIN private.party_payment_balances party_payment ON party_payment.organization_id=shop AND party_payment.id=b.source_id
      AND (b.source='Party settlement' OR b.id LIKE 'advance:%')
    LEFT JOIN public.party_allocations allocation ON allocation.organization_id=shop AND allocation.id=b.source_id AND b.id LIKE 'allocation:%'
    LEFT JOIN public.party_payments allocation_payment ON allocation_payment.organization_id=shop AND allocation_payment.id=allocation.payment_id
    LEFT JOIN public.inventory_document_balances allocation_stock ON allocation_stock.organization_id=shop AND allocation_stock.id=allocation.inventory_document_id
    LEFT JOIN public.party_documents allocation_credit ON allocation_credit.organization_id=shop AND allocation_credit.id=allocation.document_id
    LEFT JOIN private.shop_chart_of_accounts money ON money.organization_id=shop
      AND money.code=CASE WHEN b.debit_code LIKE 'money:%' THEN b.debit_code ELSE b.credit_code END AND b.cash_delta<>0
  )
  SELECT count(*)::int,coalesce(jsonb_agg(jsonb_build_object(
    'id',d.id,'date',d.business_date,'recordedAt',d.recorded_at,'eventOrder',d.event_order,'documentOrder',d.document_order::text,
    'description',d.description,'source',d.source,'sourceId',d.source_id,'stockDocumentId',d.stock_document_id,
    'creditDocumentId',d.credit_document_id,'partyPaymentId',d.party_payment_id,'reference',d.reference,'note',d.note,'dueDate',d.due_date,
    'account',d.account_name,'status',d.status,'amountMinor',d.amount_minor::text,
    'dueChangeMinor',d.due_delta::text,'advanceChangeMinor',d.advance_delta::text,'cashMinor',d.cash_delta::text,
    'runningDueMinor',d.running_due::text,'runningAdvanceMinor',d.running_advance::text
  ) ORDER BY d.row_order) FILTER(WHERE row_order<=100),'[]') INTO count_rows,result
  FROM details d;
  RETURN jsonb_build_object('accountNumber',account_number,'controlNumber',CASE c.kind WHEN 'customer' THEN '1100' ELSE '2100' END,
    'rows',result,'hasMore',count_rows>100);
END;
$$;

CREATE FUNCTION public.shop_subledger_read(p_org uuid,p_party uuid,p_query jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT private.shop_subledger_read(p_org,p_party,p_query);
$$;
REVOKE ALL ON FUNCTION private.shop_subledger_read(uuid,uuid,jsonb),public.shop_subledger_read(uuid,uuid,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.shop_subledger_read(uuid,uuid,jsonb),public.shop_subledger_read(uuid,uuid,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';

COMMIT;

