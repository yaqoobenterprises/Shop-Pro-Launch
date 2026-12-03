import { Wordmark } from "./Wordmark";

/** Session restoration has no reliable percentage; show an indeterminate state. */
export function WorkspaceOpening({ label }: { label: string }) {
  return (
    <div className="workspace-opening" role="status" aria-label={label}>
      <Wordmark />
      <span className="workspace-opening__track" aria-hidden="true"><i /></span>
      <span>{label}</span>
    </div>
  );
}
