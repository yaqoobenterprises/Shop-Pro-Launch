import { ledgerService } from './ledgerService';
import { serializeCSV } from '../lib/utils';
import { getKarachiBusinessDate } from '../lib/dates';
import { getSecurityPrincipal } from '../lib/security';
import { getSupabaseClient } from '../lib/supabase';
import { requireAuthoritativeCloudRead } from './ledgerReadPolicy';
const exportTables = ['inventory_items','inventory_components','inventory_documents','inventory_lines','inventory_movements',
 'inventory_payments','inventory_document_reversals','party_documents','party_payments','party_allocations','ticket_bookings','inventory_corrections','inventory_parties'] as const;
/** Owner record export. Live, paginated and scoped; not a database recovery archive. */
export async function prepareSettingsExport(format: 'csv' | 'json') {
 const principal=getSecurityPrincipal();
 await requireAuthoritativeCloudRead(principal,'shop export');
 const tables: Record<string, Record<string,unknown>[]>={transactions:await ledgerService.getAllFilteredTransactions({status:'all'},{requireCloudSource:true}) as unknown as Record<string,unknown>[]};
 for(const name of exportTables){
  const rows: Record<string,unknown>[]=[];
  for(let from=0;;from+=500){
   const {data,error}=await getSupabaseClient().rpc('shop_record_export',{target_shop:principal!.organizationId,table_name:name,page_number:from/500});
   if(error)throw new Error(`Export incomplete: ${name}. Retry while connected.`,{cause:error});
   rows.push(...data);if(data.length<500)break;
  }
  tables[name]=rows;
 }
 const csvRows: unknown[][]=[];
 for(const [table,rows] of Object.entries(tables))for(const row of rows)for(const [field,value]of Object.entries(row))csvRows.push([table,row.id,field,typeof value==='object'?JSON.stringify(value):value]);
 return {content:format==='json'?JSON.stringify({version:2,exportedAt:new Date().toISOString(),tables},null,2):`\uFEFF${serializeCSV(['Table','Record ID','Field','Value'],csvRows as (string|number)[][])}`,
  filename:`shop_pro_records_${getKarachiBusinessDate()}.${format}`,mimeType:format==='json'?'application/json':'text/csv;charset=utf-8;'};
}
