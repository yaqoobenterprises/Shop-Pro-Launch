import { useEffect, useState } from 'react';
import { isDemoOrganization } from '../../services/ledgerReadPolicy';
import { getOfflineQueue } from '../../services/offlineQueue';
import { getSecurityPrincipal } from '../../lib/security';
import { flushPostings, retryPosting, OUTBOX_CHANGED, pendingPostings, type Posting } from '../../services/postingOutbox';
export function PendingEntries() {
  const [rows, setRows] = useState<Posting[]>([]);
  const [cashPending, setCashPending] = useState(0);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const principal = getSecurityPrincipal();
      if(isDemoOrganization(principal?.organizationId)){if(active){setRows([]);setCashPending(0);}return;}
      const [postings, cash] = await Promise.all([pendingPostings(), getOfflineQueue()]);
      if (active) { setRows(postings); setCashPending(cash.filter(row => row.organizationId === principal?.organizationId && row.createdBy === principal?.id).length); }
    };
    const load = () => { void refresh().catch(() => {}); };
    const sync = () => { void flushPostings().then(load).catch(load); };
    load(); sync();
    const interval = window.setInterval(sync, 10000);
    window.addEventListener(OUTBOX_CHANGED, load); window.addEventListener('online', sync);
    const visible = () => { if (document.visibilityState === 'visible') sync(); };
    document.addEventListener('visibilitychange', visible);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener(OUTBOX_CHANGED,load); window.removeEventListener('online',sync); document.removeEventListener('visibilitychange',visible); };
  }, []);
  const count = rows.length + cashPending;
  if (!count) return null;
  return <aside className="posting-status" aria-label="Pending entries"><span role="status">{count} entries pending</span>
    {rows.length>0 && <details><summary>View pending</summary>{rows.map(row=>{
      const payload=row.args.payload as {kind?:string;business_date?:string;date?:string;reference?:string}|undefined;
      const title=payload?.reference||({sale:'Sale',purchase:'Purchase',count:'Stock count',use:'Stock use',opening:'Opening stock'}[payload?.kind||''])||'Entry';
      return <div key={row.key}><p><strong>{title}</strong> · {payload?.business_date||payload?.date||''} · {row.status==='failed'?'Failed':'Pending'}</p>{row.error&&<p role="status">{row.error}</p>}<button className="button button-secondary" type="button" onClick={()=>void retryPosting(row.key)}>Retry</button></div>;
    })}<button type="button" className="button button-secondary" onClick={()=>void flushPostings(true)}>Retry entries</button></details>}
  </aside>;
}
