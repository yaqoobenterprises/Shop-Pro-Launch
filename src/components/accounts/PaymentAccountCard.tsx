import { accountColorIndex } from '../../lib/accountColors';
import React, { useEffect, useId, useRef, useState } from 'react';
import { Banknote, Landmark, Pencil, Power, WalletCards } from 'lucide-react';
import type { LedgerAccount } from '../../types/ledger';
import { findAccountProvider } from '../../lib/accountProviders';
import { formatPaisa } from '../../lib/money';
import { AnimatedAmount } from '../common/AnimatedAmount';
import { Input } from '../common/Input';
import { Button } from '../common/Button';

interface Props {
  account: LedgerAccount;
  colorIndex?: number;
  busy: boolean;
  unavailable?: boolean;
  editing: boolean;
  name: string;
  error: string;
  deactivateReason: string;
  onHistory?: () => void;
  onStatement?: () => void;
  onLedger?: () => void;
  onEdit: (trigger: HTMLButtonElement) => void;
  onNameChange: (name: string) => void;
  onSave: () => void;
  onCancel: () => void;
  onStatusChange: (trigger: HTMLButtonElement) => void;
}

/** Presentation and keyboard editing; account writes remain in AccountsView. */
export function PaymentAccountCard({ account, colorIndex, busy, unavailable, editing, name, error, deactivateReason,
  onHistory, onStatement, onLedger, onEdit, onNameChange, onSave, onCancel, onStatusChange }: Props) {
  const nameInput = useRef<HTMLInputElement>(null);
  const helpId = useId();
  const [showHelp, setShowHelp] = useState(false);
  const accountName = account.name?.trim() || 'Account name unavailable';
  useEffect(() => { if (editing) { nameInput.current?.focus(); nameInput.current?.select(); } }, [editing]);
  useEffect(() => { if (error && !busy) nameInput.current?.focus(); }, [error, busy]);
  const brand = findAccountProvider(accountName);
  const kind = account.type === 'CASH' ? 'Cash' : account.type === 'BANK' ? 'Bank' : account.type === 'DIGITAL_WALLET' ? 'Wallet' : 'Other';
  const markClass = brand ? brand.logo ? `account-brand--${brand.key}` : 'account-brand--provider'
    : `account-brand--${account.type.toLowerCase().replace('_', '-')}`;
  return <article className="account-card" data-active={account.is_active} data-kind={account.type} aria-label={accountName} style={{ "--account-accent": `var(--sp-chart-${(colorIndex ?? accountColorIndex(account.id)) + 1})` } as React.CSSProperties}>
    <div className="account-top">
      <div className={`account-brand ${markClass}`} role="img"
        aria-label={brand ? `${brand.name} ${brand.logo ? 'logo' : 'brand mark'}` : `${kind} account`}
        style={brand && !brand.logo ? { '--account-brand-color': brand.color } as React.CSSProperties : undefined}>
        {brand?.logo ? <img src={brand.logo} alt="" /> : brand ? <span className="account-brand-wordmark" aria-hidden="true">{brand.mark}</span>
          : account.type === 'CASH' ? <Banknote aria-hidden="true" /> : account.type === 'BANK' ? <Landmark aria-hidden="true" /> : <WalletCards aria-hidden="true" />}
      </div>
      <div className="account-actions">
        <button type="button" onClick={event => onEdit(event.currentTarget)} disabled={busy || editing}
          className="account-action-button account-edit-button" aria-label={`Edit ${accountName}`}><Pencil aria-hidden="true" /></button>
        <button type="button" className={`account-action-button account-status-button${account.is_active ? ' is-deactivate' : ' is-reactivate'}`}
          onFocus={() => { if (deactivateReason) setShowHelp(true); }}
          onClick={event => { if (deactivateReason) setShowHelp(true); else onStatusChange(event.currentTarget); }} disabled={busy}
          aria-disabled={Boolean(deactivateReason) || busy} aria-describedby={showHelp && deactivateReason ? helpId : undefined}
          aria-label={`${account.is_active ? 'Deactivate' : 'Reactivate'} ${accountName}`}
          ><Power aria-hidden="true" /></button>
      </div>
    </div>
    {editing ? <form className="account-name-editor" aria-label={`Rename ${accountName}`} noValidate aria-busy={busy}
      onSubmit={event => { event.preventDefault(); if (!busy) onSave(); }}
      onKeyDown={event => { if (event.key === 'Escape' && !busy) { event.preventDefault(); onCancel(); } }}>
      <Input ref={nameInput} label="Account name" aria-label={`${accountName} account name`} value={name} error={error}
        disabled={busy} onChange={event => onNameChange(event.target.value)} />
      <div><Button type="submit" size="sm" disabled={busy}>{busy ? 'Updating…' : 'Save name'}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>Cancel</Button></div>
    </form> : <h2>{accountName}</h2>}
    <div className="account-card__meta"><span>{kind}</span>{account.is_default && <span className="account-card__primary">Primary</span>}{!account.is_active && <span>Inactive</span>}</div>
    <strong className="metric-amount" data-long={Number.isSafeInteger(Number(account.balance_paisa)) && formatPaisa(Number(account.balance_paisa)).length > 18}>
      <AnimatedAmount amountPaisa={Number(account.balance_paisa)} error={unavailable} />
    </strong>
    {account.balance_source === "cached" && <small>Last saved balance</small>}
    {account.balance_source === "pending" && <small>Pending opening balance</small>}
    {(onHistory || onStatement || onLedger) && <div className="account-links">
      {onHistory && <button type="button" className="account-history-link" onClick={onHistory}>View transactions</button>}
      {onStatement && <button type="button" className="account-history-link" onClick={onStatement}>View statement</button>}
      {onLedger && <button type="button" className="account-history-link" onClick={onLedger}>View ledger</button>}
    </div>}
    {showHelp && deactivateReason && <p className="account-card__help" id={helpId} role="status">{deactivateReason}</p>}
  </article>;
}
