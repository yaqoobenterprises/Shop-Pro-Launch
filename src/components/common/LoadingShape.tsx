import "./loading-shapes.css";
import { useDelayedLoading } from "../../hooks/useDelayedLoading";
type Kind = "chart" | "donut" | "categories" | "rows" | "accounts" | "chat" | "settings";
export function LoadingShape({ kind, label }: { kind: Kind; label: string }) {
  const visible = useDelayedLoading(true);
  return <div className={`sp-load-shape sp-load-${kind}`} role="status" style={{ visibility: visible ? "visible" : "hidden" }}><span className="sr-only">{label}</span>
    <div className="sp-load-art" aria-hidden="true">
      {kind === "chart" ? <div className="sp-load-chart-space" />
        : kind === "donut" ? <div className="sp-load-donut-space" />
        : kind === "categories" ? [0,1,2,3].map(i => <div key={i} className="sp-load-category"><div className="sp-load-row"><i/><b/></div><em/></div>)
        : kind === "accounts" ? [0,1,2,3].map(i => <div className="sp-load-account" key={i}><i/><b/><em/></div>)
        : kind === "chat" ? [0,1,2].map(i => <div key={i} className="sp-load-bubble"><i/><em/></div>)
        : [0,1,2,3,4].map(i => <div key={i} className="sp-load-row"><i/><b/></div>)}
    </div></div>;
}
