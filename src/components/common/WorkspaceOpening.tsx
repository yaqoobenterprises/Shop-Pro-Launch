import { Wordmark } from "./Wordmark";
import { useDelayedLoading } from "../../hooks/useDelayedLoading";

/** Session restoration has no reliable percentage; show an indeterminate state. */
export function WorkspaceOpening({ label }: { label: string }) {
  const visible = useDelayedLoading(true);
  return (
    <div className="workspace-opening" role="status" aria-label={label} style={{ visibility: visible ? "visible" : "hidden" }}>
      <Wordmark />
      <span className="workspace-opening__track" aria-hidden="true"><i /></span>
      <span>{label}</span>
    </div>
  );
}
