import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { financeService } from '../../services/financeService';
import { useFinanceCommand } from '../../hooks/useFinanceCommand';
import { formatQuantity, minorFromRupees, signedMinorFromRupees, shopToday } from '../../lib/financeMoney';
import { AccountField, CommandFeedback, PartyField, SelectField, TextField } from './FinanceFields';
import type { FinanceAccount, FinanceItem, FinanceParty } from '../../types/finance';

export function FinanceMoneyForm({ org, accounts, parties, items, manager, owner, onPosted }: { org: string; accounts: FinanceAccount[]; parties: FinanceParty[]; items: FinanceItem[]; manager: boolean; owner: boolean; onPosted: () => void }) {
  const state = useFinanceCommand(org, onPosted);
  const [kind, setKind] = useState('EXPENSE'), [date, setDate] = useState(shopToday()), [amount, setAmount] = useState('');
  const [account, setAccount] = useState(accounts.find(a => a.payment)?.id || ''), [toAccount, setToAccount] = useState(''), [party, setParty] = useState('');
  const [reason, setReason] = useState(''), [interest, setInterest] = useState('0'), [item, setItem] = useState(''), [quantity, setQuantity] = useState(''), [direction, setDirection] = useState('OUT');
  const [asset, setAsset] = useState(''), [assets, setAssets] = useState<{ id: string; name: string }[]>([]), [paperReviewed, setPaperReviewed] = useState(false);
  useEffect(() => { let active = true; if (owner) void financeService.page<{ id: string; name: string }>(org, 'ASSETS').then(page => { if (active) setAssets(page.rows); }).catch(() => {}); return () => { active = false; }; }, [org, owner]);
  const stock = kind.startsWith('STOCK'), count = kind === 'CASH_COUNT', day = kind === 'DAY_CHECK';
  async function save(saveOnly: boolean) {
    try {
      const payload: Record<string, unknown> = { businessDate: date, reason };
      if (stock) payload.lines = [{ itemId: item, quantity, direction, ...(direction === 'IN' ? { valueMinor: minorFromRupees(amount) } : {}) }];
      else if (count) payload.counts = [{ accountId: account, countedMinor: (accounts.find(a => a.id === account)?.paymentKind === 'BANK' ? signedMinorFromRupees : minorFromRupees)(amount) }];
      else if (day) payload.paperReviewed = paperReviewed;
      else {
        payload.amountMinor = minorFromRupees(amount); payload.partyId = party || null;
        if (kind === 'TRANSFER') { payload.fromAccountId = account; payload.toAccountId = toAccount; }
        else if (kind === 'DEPRECIATION') payload.assetId = asset;
        else { payload.payments = [{ accountId: account, amountMinor: minorFromRupees(amount) }]; payload.name = reason; payload.interestMinor = minorFromRupees(interest); }
      }
      await state.run(day ? 'period' : 'control', kind, payload, saveOnly);
    } catch (error) { state.setError(error instanceof Error ? error.message : 'Check amounts.'); }
  }
  return <form className="space-y-5" onSubmit={e => { e.preventDefault(); void save(false); }}><h2 className="text-xl font-semibold">Money & daily checks</h2><fieldset disabled={state.locked} className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><SelectField label="What happened?" value={kind} onChange={setKind}><option value="EXPENSE">Pay a business expense</option><option value="STOCK_USE">Record printing paper used today</option><option value="CASH_COUNT">Count cash / reconcile account balance</option><option value="DAY_CHECK">Finish the daily check</option>{manager && <option value="TRANSFER">Transfer between own accounts</option>}{owner && <><option value="CAPITAL">Owner adds capital</option><option value="DRAWING">Owner takes drawings</option><option value="LOAN_IN">Receive a loan</option><option value="LOAN_OUT">Repay principal + interest</option><option value="ASSET_PURCHASE">Buy equipment</option><option value="DEPRECIATION">Record equipment depreciation</option><option value="STOCK_ADJUST">Explain stock count / waste correction</option></>}</SelectField><TextField label="Business date" type="date" value={date} onChange={setDate} required /></div>
      {stock && <><SelectField label="Stock item" value={item} onChange={setItem} required><option value="">Choose stock</option>{items.filter(i => kind === 'STOCK_USE' ? i.kind === 'PAPER' : ['GOODS', 'PAPER'].includes(i.kind)).map(i => <option key={i.id} value={i.id}>{i.name} ({formatQuantity(i.quantity)} {i.unit} available)</option>)}</SelectField><TextField label="Quantity in base units" value={quantity} onChange={setQuantity} required />{kind === 'STOCK_USE' && <p className="text-sm text-muted-foreground">Count printing sheets used. Exclude paper sold as goods and paper supplied by the customer. Record waste separately.</p>}{kind === 'STOCK_ADJUST' && <SelectField label="Correction direction" value={direction} onChange={setDirection}><option value="OUT">Decrease / waste</option><option value="IN">Increase after verified count</option></SelectField>}</>}
      {day ? <label className="flex items-start gap-3 rounded-lg border border-input p-4 text-sm"><input type="checkbox" checked={paperReviewed} onChange={e => setPaperReviewed(e.target.checked)} className="mt-1" />I reviewed printing paper use, including any day with zero use, and resolved the cash count.</label> : (!stock || (kind === 'STOCK_ADJUST' && direction === 'IN')) && <TextField label={count ? 'Counted / statement balance (PKR)' : stock ? 'Verified stock carrying cost (PKR)' : 'Amount (PKR)'} value={amount} onChange={setAmount} required />}
      {!stock && !day && kind !== 'DEPRECIATION' && <AccountField accounts={accounts} value={account} onChange={setAccount} />}{kind === 'TRANSFER' && <AccountField accounts={accounts} value={toAccount} onChange={setToAccount} label="To account" />}
      {['LOAN_IN', 'LOAN_OUT', 'ASSET_PURCHASE'].includes(kind) && <PartyField parties={parties} value={party} onChange={setParty} supplier optional={kind === 'ASSET_PURCHASE'} />}{kind === 'LOAN_OUT' && <TextField label="Interest included in payment (PKR)" value={interest} onChange={setInterest} />}
      {kind === 'DEPRECIATION' && <SelectField label="Equipment" value={asset} onChange={setAsset} required><option value="">Choose equipment</option>{assets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</SelectField>}
      <TextField label={kind === 'ASSET_PURCHASE' ? 'Equipment name' : 'Description / reason'} value={reason} onChange={setReason} required={['EXPENSE', 'STOCK_ADJUST', 'ASSET_PURCHASE'].includes(kind)} />
      <div className="flex flex-wrap gap-3"><Button type="submit">Save to books</Button><Button type="button" variant="outline" onClick={() => void save(true)}>Save draft</Button></div></fieldset><CommandFeedback state={state} /></form>;
}
