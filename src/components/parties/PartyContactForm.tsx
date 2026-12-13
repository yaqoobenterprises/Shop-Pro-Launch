import { useState } from 'react';
import { Input } from '../common/Input';
import { Button } from '../ui/button';
import { getKarachiBusinessDate } from '../../lib/dates';
import { parsePartyAmount } from '../../lib/partyAmounts';
import type { PartyAction, PartyContact, PartyKind } from '../../types/parties';
import { PartySelect } from './PartySelect';
export type PartySubmit = (action: PartyAction, data: Record<string, unknown>) => void;
export function PartyContactForm({ kind, contact, locked, onSubmit }: {
  kind: PartyKind; contact?: PartyContact; locked: boolean; onSubmit: PartySubmit;
}) {
  const [name, setName] = useState(contact?.name || ''), [phone, setPhone] = useState(contact?.phone || '');
  const [notes, setNotes] = useState(contact?.notes || ''), [opening, setOpening] = useState('');
  const [direction, setDirection] = useState('DUE'), [date, setDate] = useState(getKarachiBusinessDate());
  const [error, setError] = useState('');
  const customer = kind === 'CUSTOMER';
  return <form className="party-form" onSubmit={event => {
    event.preventDefault(); setError('');
    try {
      onSubmit(contact ? 'EDIT' : 'CREATE', { ...(contact ? { id: contact.id, version: contact.version } : {}),
        kind, name: name.trim(), phone: phone.trim(), notes, openingMinor: parsePartyAmount(opening || '0'), openingDirection: direction, date });
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Review the opening balance.'); }
  }}>
    <fieldset disabled={locked} className="party-form">
      <Input label={`${customer ? 'Customer' : 'Supplier'} name`} required maxLength={150} value={name} onChange={event => setName(event.target.value)} />
      <Input label="Phone (optional)" type="tel" maxLength={40} value={phone} onChange={event => setPhone(event.target.value)} />
      <Input label="Notes (optional)" maxLength={500} value={notes} onChange={event => setNotes(event.target.value)} />
      {!contact && <details className="inventory-optional party-form">
        <summary>Opening balance</summary>
        <div className="party-form">
          <Input label="Amount" inputMode="decimal" placeholder="0.00" value={opening} onChange={event => setOpening(event.target.value)} />
          <PartySelect label="Balance direction" value={direction} onChange={setDirection}>
            <option value="DUE">{customer ? 'Customer owes you' : 'You owe the supplier'}</option>
            <option value="ADVANCE">{customer ? 'Advance received' : 'Advance paid'}</option>
          </PartySelect>
          <Input label="Opening balance date" type="date" max={getKarachiBusinessDate()} value={date} onChange={event => setDate(event.target.value)} />
          <p className="party-hint">Opening balances do not move money between accounts.</p>
        </div>
      </details>}
      <Button type="submit">{contact ? 'Save details' : `Add ${customer ? 'customer' : 'supplier'}`}</Button>
    </fieldset>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </form>;
}
