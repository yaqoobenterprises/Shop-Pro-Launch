import { useCallback,useEffect,useRef,useState } from "react";
import { useWorkspaceReadCache,readWorkspace } from "../../context/WorkspaceReadCache";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { ledgerService } from "../../services/ledgerService";
import { loadReportRecords,type ReportScope } from "../../services/reportsV2Service";
import type { Category,LedgerAccount,Transaction } from "../../types/ledger";
type Result={key:string;records:Transaction[]};
export function useReportsV2(scope:ReportScope,previous:ReportScope|null) {
  const cache=useWorkspaceReadCache();
  const key="reports-v2:"+JSON.stringify(scope);
  const previousKey=previous?"reports-v2:"+JSON.stringify(previous):"";
  const [result,setResult]=useState<Result|null>(()=>{const records=cache?.get<Transaction[]>(key);return records?{key,records}:null;});
  const [comparison,setComparison]=useState<Result|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [comparisonError,setComparisonError]=useState("");
  const [categories,setCategories]=useState<Category[]>([]);
  const [accounts,setAccounts]=useState<LedgerAccount[]>([]);
  const [metadataError,setMetadataError]=useState("");
  const request=useRef(0);
  const loadMetadata=useCallback(async()=>{
    setMetadataError("");
    try {
      const [cats,accs]=await Promise.all([readWorkspace(cache,"reports-v2:categories",()=>ledgerService.getCategories()),readWorkspace(cache,"reports-v2:accounts",()=>ledgerService.getPaymentAccounts({includeInactive:true}))]);
      setCategories(cats);setAccounts(accs);
    }catch{setCategories([]);setAccounts([]);setMetadataError("Filter options unavailable. Retry.");}
  },[cache]);
  useEffect(()=>{void loadMetadata();},[loadMetadata]);
  const load=useCallback(async()=>{
    const id=++request.current;
    setLoading(true);setError("");setComparisonError("");
    const current=cache?.get<Transaction[]>(key);
    if(current)setResult({key,records:current});
    const comparisonTask=previous?readWorkspace(cache,previousKey,()=>loadReportRecords(previous)).then(records=>{
      if(id===request.current)setComparison({key:previousKey,records});
    }).catch(()=>{if(id===request.current){setComparison(null);setComparisonError("Comparison unavailable.");}}):Promise.resolve();
    try{
      const records=await readWorkspace(cache,key,()=>loadReportRecords(scope));
      if(id===request.current)setResult({key,records});
    }catch(e){if(id===request.current){setResult(null);setError(e instanceof Error?e.message:"Report unavailable.");}}
    finally{if(id===request.current)setLoading(false);}
    await comparisonTask;
  },[cache,key,previous,previousKey,scope]);
  const invalidateRequest=useCallback(()=>{request.current++;},[]);
  useEffect(()=>{void load();return invalidateRequest;},[load,invalidateRequest]);
  useLedgerRefresh(async()=>{await Promise.all([load(),loadMetadata()]);});
  return {records:result?.key===key?result.records:null,previousRecords:comparison?.key===previousKey?comparison.records:null,loading:loading||(!error&&result?.key!==key),error,comparisonError,categories,accounts,metadataError,reload:load,reloadMetadata:loadMetadata};
}
