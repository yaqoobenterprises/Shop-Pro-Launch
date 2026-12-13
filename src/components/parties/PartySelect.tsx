import { useId, type ReactNode } from 'react';
export function PartySelect({ label, value, onChange, children, required = false, disabled = false }: {
  label: string; value: string; onChange: (value: string) => void; children: ReactNode; required?: boolean; disabled?: boolean;
}) {
  const id = useId();
  return <div className="party-select"><label htmlFor={id}>{label}</label>
    <select id={id} value={value} required={required} disabled={disabled} onChange={event => onChange(event.target.value)}>{children}</select>
  </div>;
}
