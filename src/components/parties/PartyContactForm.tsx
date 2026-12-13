import { useState } from 'react';
import { Input } from '../common/Input';
import { Button } from '../ui/button';
import { getKarachiBusinessDate } from '../../lib/dates';
import { inventoryMinor } from '../../lib/inventoryNumbers';
import type { PartyAction, PartyContact, PartyKind } from '../../types/parties';
import { PartySelect } from './PartySelect';
export type PartySubmit = (action: PartyAction, data: Record<string, unknown>) => void;
export function PartyContactForm({ kind, contact, locked, onSubmit }: {
  kind: PartyKind; contact?: PartyContact; locked: boolean; onSubmit: PartySubmit;
}) {
  const [name, setName] = useState(contact?.name || ''), [phone, setPhone] = useState(contact?.phone || '');
  const [notes, setNotes] = useState(contact?.notes || ''), [opening, setOpening] = useState('0');
  const [direction, setDirection] = useState('DUE'), [date, setDate] = useState(getKarachiBusinessDate());
  const [error, setError] = useState('');
  const customer = kind === 'CUSTOMER';
  return <form className="party-form" onSubmit={event => {
    event.preventDefault(); setError('');
    try {
      onSubmit(contact ? 'EDIT' : 'CREATE', { ...(contact ? { id: contact.id, version: contact.version } : {}),
        kind, name: name.trim(), phone: phone.trim(), notes, openingMinor: inventoryMinor(opening), openingDirection: direction, date });
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Review the opening balance.'); }
  }}>
    <fieldset disabled={locked} className="party-form">
      <Input label={`${customer ? 'Customer' : 'Supplier'} name`} required maxLength={100} value={name} onChange={event => setName(event.target.value)} />
      <Input label="Phone (optional)" type="tel" maxLength={40} value={phone} onChange={event => setPhone(event.target.value)} />
      <Input label="Notes (optional)" maxLength={500} value={notes} onChange={event => setNotes(event.target.value)} />
      {!contact && <>
        <Input label="Opening balance (Rs)" inputMode="decimal" required value={opening} onChange={event => setOpening(event.target.value)} />
        <PartySelect label="Balance direction" value={direction} onChange={setDirection}>
          <option value="DUE">{customer ? 'Customer owes you' : 'You owe the supplier'}</option>
          <option value="ADVANCE">{customer ? 'Customer advance you already hold' : 'Advance already paid to supplier'}</option>
        </PartySelect>
        <Input label="Opening balance date" type="date" required max={getKarachiBusinessDate()} value={date} onChange={event => setDate(event.target.value)} />
        <p className="party-hint">Use the verified balance before new entries. This does not change cash or bank balances.</p>
      </>}
      <Button type="submit">{contact ? 'Save details' : `Add ${customer ? 'customer' : 'supplier'}`}</Button>
    </fieldset>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </form>;
}
