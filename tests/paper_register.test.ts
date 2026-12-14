import {describe,it,expect} from 'vitest';
import {parsePaperRegister,registerRowKey} from '../src/lib/paperRegister';
describe('paper register preview and identity',()=>{
 it('parses quoted descriptions and rejects invalid dates, types and amounts',()=>{
  const rows=parsePaperRegister('Date,Description,Amount,Type\n2026-12-01,"Rent, shop",100,expense\n2026-02-30,Invalid,20,income\n2027-01-01,Future,20,income\n2026-12-01,Bad,20,purchase','2026-12-14');
  expect(rows[0]).toMatchObject({isValid:true,categoryName:'Rent, shop',amountPaisa:10000});expect(rows.slice(1).every(row=>!row.isValid)).toBe(true);
 });
 it('keeps reimport identity stable and preserves two intentionally repeated rows',async()=>{
  const csv='2026-12-01,Rent,100,expense\n2026-12-01,Rent,100,expense';
  const first=parsePaperRegister(csv,'2026-12-14'),again=parsePaperRegister(csv,'2026-12-14');
  expect(await registerRowKey('shop',first[0])).toBe(await registerRowKey('shop',again[0]));
  expect(await registerRowKey('shop',first[0])).not.toBe(await registerRowKey('shop',first[1]));
  expect(await registerRowKey('shop',first[0])).not.toBe(await registerRowKey('other',first[0]));
 });
});
