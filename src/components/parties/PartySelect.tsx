import { useId, type ReactNode } from 'react';
import { Select } from '../common/Select';

export function PartySelect({ label, value, onChange, children, required, disabled, inline }: {
  label: string; value: string; onChange: (value: string) => void; children: ReactNode;
  required?: boolean; disabled?: boolean; inline?: boolean;
}) {
  const id = useId();
  return <div className="party-select">
    <label className={inline ? 'sr-only' : undefined} htmlFor={id}>{label}</label>
    <Select id={id} value={value} required={required} disabled={disabled} onChange={event => onChange(event.target.value)}>{children}</Select>
  </div>;
}
