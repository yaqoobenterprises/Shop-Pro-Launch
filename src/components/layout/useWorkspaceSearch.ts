import { useEffect, useState } from "react";
import { getSecurityPrincipal } from "../../lib/security";
import { getSupabaseClient } from "../../lib/supabase";
import type { AppView } from "../../context/AppContext";
import { ledgerService } from "../../services/ledgerService";
import type { Transaction } from "../../types/ledger";
/** Queries the existing organization-scoped service; stale results never replace a newer query. */
type CatalogMatch={id:string;label:string;detail:string;view:AppView};
export function useWorkspaceSearch(query: string, open: boolean) {
  const [state, setState] = useState<{ query: string; rows: Transaction[]; error?: string }>({ query: "", rows: [] });
  const [matches,setMatches]=useState<CatalogMatch[]>([]);
  const search = query.trim();
  useEffect(() => {
    if (!open || search.length < 2) return;
    let active = true;setMatches([]);
    const timer = window.setTimeout(() => {
      const principal=getSecurityPrincipal();
      if(principal&&navigator.onLine)void getSupabaseClient().rpc('shop_search',{target_shop:principal.organizationId,search_text:search}).then(({data,error})=>{if(active&&!error&&Array.isArray(data))setMatches(data);});
      void ledgerService.getFilteredTransactions({ searchQuery: search, status: "all", limit: 6, offset: 0 }).then(result => {
        if (active) setState({ query: search, rows: result.transactions });
      }).catch(() => { if (active) setState({ query: search, rows: [], error: "Entries could not be searched. Try again in Entries." }); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [search, open]);
  return search.length < 2 || !open ? { rows: [], matches:[], loading: false, error: undefined } : { matches, rows: state.query === search ? state.rows : [], loading: state.query !== search, error: state.query === search ? state.error : undefined };
}
