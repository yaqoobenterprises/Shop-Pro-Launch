import "./loading-shapes.css";
type Kind = "chart" | "donut" | "categories" | "rows" | "accounts" | "chat" | "settings";
export function LoadingShape({ kind, label }: { kind: Kind; label: string }) {
  return <div className={`sp-load-shape sp-load-${kind}`} role="status"><span className="sr-only">{label}</span>
    <div className="sp-load-art" aria-hidden="true">
      {kind === "chart" ? <div className="sp-load-bars">{[38,68,50,86,57,74,43,62].map((height,i) => <i key={i} style={{height:`${height}%`}} />)}</div>
        : kind === "donut" ? <><div className="sp-load-ring"/>{[0,1,2].map(i => <div key={i} className="sp-load-row"><i/><b/></div>)}</>
        : kind === "categories" ? [0,1,2,3].map(i => <div key={i} className="sp-load-category"><div className="sp-load-row"><i/><b/></div><em/></div>)
        : kind === "accounts" ? [0,1,2,3].map(i => <div className="sp-load-account" key={i}><i/><b/><em/></div>)
        : kind === "chat" ? [0,1,2].map(i => <div key={i} className="sp-load-bubble"><i/><em/></div>)
        : [0,1,2,3,4].map(i => <div key={i} className="sp-load-row"><i/><b/></div>)}
    </div></div>;
}
