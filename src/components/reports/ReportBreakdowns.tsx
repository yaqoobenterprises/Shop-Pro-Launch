import type { ReportCategoryBucket } from "../../lib/reportAnalytics";
import { formatPaisa } from "../../lib/money";
import { LoadingShape } from "../common/LoadingShape";
export function ReportBreakdowns({rows,loading,error}:{rows:ReportCategoryBucket[];loading:boolean;error:boolean}) {
  return <div className="r2-breakdowns">{(["income","expense"] as const).map(type=>{
    const items=rows.filter(r=>r.type===type).sort((a,b)=>b.total_paisa-a.total_paisa||a.category_name.localeCompare(b.category_name));
    const total=items.reduce((sum,r)=>sum+r.total_paisa,0);
    return <section key={type} className="r2-panel"><h2>{type==="income"?"Income sources":"Expense categories"}</h2>
      {loading?<LoadingShape kind="categories" label="Loading categories…"/>:error?<p>Categories unavailable.</p>:!items.length?<p>No matching categories.</p>:<ul className="r2-categories">{items.map((r,i)=>{
        const share=total>0?100*r.total_paisa/total:0;
        return <li key={r.key}><div className="r2-category-label"><span title={r.category_name}>{r.category_name}</span><strong>{formatPaisa(r.total_paisa)}</strong></div><div className="r2-category-share"><span className="r2-track"><i data-color={i%6} style={{width:`${Math.max(0,Math.min(100,share))}%`}}/></span><small>{share.toFixed(1)}%</small></div></li>;
      })}</ul>}
    </section>;
  })}</div>;
}
