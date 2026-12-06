import { expect,it } from 'vitest';
import { inventoryMinor,inventoryMoney,inventoryQuantity,inventoryUnits } from '../src/lib/inventoryNumbers';
it('keeps amounts and decimal stock exact without floating point',()=>{expect(inventoryMinor('99.95')).toBe('9995');expect(inventoryMoney('9007199254740991')).toBe('Rs 90,071,992,547,409.91');expect(inventoryUnits('0.125')).toBe(125n);expect(inventoryQuantity('99.500')).toBe('99.5');expect(()=>inventoryUnits('-1')).toThrow();expect(()=>inventoryUnits('1.0001')).toThrow();expect(()=>inventoryMinor('1e3')).toThrow();});
