import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, FormEvent } from 'react';
import { X, ArrowLeft, Search, AlertCircle, FileText, Check } from 'lucide-react';
import { referenceLabel } from './format';

export function Reference({ value }: { value: string }) {
  return (
    <span className="ac-reference" title={value} aria-label={value}>
      {referenceLabel(value)}
    </span>
  );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'green' | 'amber' | 'red' }) {
  return <span className={`ac-badge ac-badge-${tone}`}>{children}</span>;
}
export function Empty({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return (
    <div className="ac-empty">
      <FileText size={26} strokeWidth={1.4} />
      <h3>{title}</h3>
      <p>{detail}</p>
      {action}
    </div>
  );
}
export function Alert({ children, tone = 'amber' }: { children: ReactNode; tone?: 'amber' | 'red' | 'green' }) {
  return (
    <div className={`ac-alert ac-alert-${tone}`} role={tone === 'red' ? 'alert' : 'status'}>
      {tone === 'green' ? <Check size={16} /> : <AlertCircle size={16} />}
      <div>{children}</div>
    </div>
  );
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="ac-field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function SearchInput({ value, onChange, placeholder = 'Search' }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <label className="ac-search">
      <Search size={15} />
      <input aria-label={placeholder} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  back,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
  back?: () => void;
}) {
  return (
    <header className="ac-page-heading">
      <div>
        {back && (
          <button className="ac-back" onClick={back}>
            <ArrowLeft size={14} />
            Back
          </button>
        )}
        {eyebrow && <div className="ac-eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions && <div className="ac-page-actions">{actions}</div>}
    </header>
  );
}
export function DateRangeFields({ from, to, onFrom, onTo }: { from: string; to: string; onFrom: (value: string) => void; onTo: (value: string) => void }) {
  return (
    <div className="ac-dates">
      <label>
        From
        <input type="date" value={from} onChange={(event) => onFrom(event.target.value)} />
      </label>
      <span>—</span>
      <label>
        To
        <input type="date" value={to} min={from || undefined} onChange={(event) => onTo(event.target.value)} />
      </label>
    </div>
  );
}
export function Modal({
  title,
  description,
  children,
  onClose,
  busy = false,
  wide = false,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
  wide?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const requestClose = () => {
    if (!busy && !root.current?.querySelector('form[aria-busy="true"]')) onClose();
  };
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const priorOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const modal = root.current;
    const first = modal?.querySelector<HTMLElement>('input, select, textarea, button');
    first?.focus();
    return () => {
      document.body.style.overflow = priorOverflow;
      previous?.focus();
    };
  }, []);
  return (
    <div className="ac-modal-backdrop">
      <div
        ref={root}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className={`ac-modal${wide ? ' ac-modal-wide' : ''}`}
        onClickCapture={(event) => {
          if (root.current?.querySelector('form[aria-busy="true"]') && (event.target as Element).closest('.ac-entry-tabs')) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') requestClose();
          if (event.key !== 'Tab') return;
          const elements = Array.from(
            root.current?.querySelectorAll<HTMLElement>(
              'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]',
            ) || [],
          ).filter((element) => !element.hidden && !element.closest('[inert]'));
          if (!elements.length) {
            event.preventDefault();
            return;
          }
          if (document.activeElement === root.current) {
            event.preventDefault();
            (event.shiftKey ? elements[elements.length - 1] : elements[0]).focus();
            return;
          }
          if (event.shiftKey && document.activeElement === elements[0]) {
            event.preventDefault();
            elements[elements.length - 1].focus();
          }
          if (!event.shiftKey && document.activeElement === elements[elements.length - 1]) {
            event.preventDefault();
            elements[0].focus();
          }
        }}
      >
        <header>
          <div>
            <h2 id={titleId}>{title}</h2>
            {description && <p id={descriptionId}>{description}</p>}
          </div>
          <button className="ac-icon-button" aria-label="Close dialog" onClick={requestClose} disabled={busy}>
            <X size={18} />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}
export function AsyncForm({
  children,
  submit,
  onClose,
  submitLabel = 'Save',
  wide = false,
}: {
  children: ReactNode;
  submit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  onClose: () => void;
  submitLabel?: string;
  wide?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    if (!busy) return;
    const modal = form.current?.closest<HTMLElement>('[role="dialog"]');
    if (!modal) return;
    const tabs = Array.from(modal.querySelectorAll<HTMLElement>('.ac-entry-tabs'));
    const original = tabs.map((element) => element.inert);
    tabs.forEach((element) => {
      element.inert = true;
    });
    modal.focus();
    return () =>
      tabs.forEach((element, index) => {
        element.inert = original[index];
      });
  }, [busy]);
  return (
    <form
      ref={form}
      className={`ac-form${wide ? ' ac-form-wide' : ''}`}
      aria-busy={busy}
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setError('');
        setBusy(true);
        try {
          await submit(event);
          onClose();
        } catch (error) {
          setError(error instanceof Error ? error.message : 'The change could not be saved.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <fieldset disabled={busy}>{children}</fieldset>
      {error && <Alert tone="red">{error}</Alert>}
      <footer>
        <button type="button" className="ac-button" disabled={busy} onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="ac-button ac-button-primary" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
      </footer>
    </form>
  );
}
