import { parseInputToPaisa } from './money';
export type RegisterRow={date:string;categoryName:string;type:'income'|'expense';amountPaisa:number;rawText:string;isValid:boolean;error?:string;occurrence:number};
function csvColumns(line:string):string[]{
 const cols:string[]=[];let value='',quoted=false;
 for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'){if(quoted&&line[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){cols.push(value.trim());value='';}else value+=c;}
 if(quoted)throw new Error('Unclosed CSV quote.');cols.push(value.trim());return cols;
}
export function parsePaperRegister(text:string,today:string):RegisterRow[]{
 const seen=new Map<string,number>();
 return text.split(/\r?\n/).filter(line=>line.trim()&&!/^date\s*,/i.test(line.trim())).map(rawText=>{
  try{
   const [date='',categoryName='',rawAmount='',explicit='']=csvColumns(rawText);
   const negative=rawAmount.startsWith('-');const amount=parseInputToPaisa(rawAmount.replace(/^-/,''));
   const type=negative||explicit.toLowerCase()==='expense'?'expense':'income';
   const validDate=/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(`${date}T00:00:00Z`))&&new Date(`${date}T00:00:00Z`).toISOString().slice(0,10)===date&&date<=today;
   const error=!validDate?'Invalid date':!categoryName?'Description required':explicit&&!['income','expense'].includes(explicit.toLowerCase())?'Invalid type':!amount.isValid||amount.paisa<=0?'Invalid amount':undefined;
   const key=JSON.stringify([date,categoryName,type,amount.paisa]);const occurrence=seen.get(key)||0;seen.set(key,occurrence+1);
   return {date,categoryName,type,amountPaisa:amount.paisa,rawText,isValid:!error,error,occurrence};
  }catch{return {date:'',categoryName:'',type:'expense',amountPaisa:0,rawText,isValid:false,error:'Invalid CSV',occurrence:0};}
 });
}
export async function registerRowKey(shop:string,row:RegisterRow):Promise<string>{
 const canonical=JSON.stringify([shop,row.date,row.categoryName.trim(),row.type,row.amountPaisa,row.occurrence]);
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));
 return `paper-v1-${Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')}`;
}
