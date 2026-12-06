import { useId,type ReactNode } from 'react';
import { Input } from '../ui/input';
export function InventoryField({label,value,onChange,decimal=false,disabled=false,required=false}:{label:string;value:string;onChange:(value:string)=>void;decimal?:boolean;disabled?:boolean;required?:boolean}){
  const id=useId();return <label htmlFor={id} className="grid gap-2 text-sm font-medium">{label}<Input id={id} value={value} onChange={event=>onChange(event.target.value)} inputMode={decimal?'decimal':undefined} disabled={disabled} required={required}/></label>;
}
export function InventorySelect({label,value,onChange,children}:{label:string;value:string;onChange:(value:string)=>void;children:ReactNode}){
  const id=useId();return <label htmlFor={id} className="grid gap-2 text-sm font-medium">{label}<select id={id} value={value} onChange={event=>onChange(event.target.value)}>{children}</select></label>;
}
export const inventoryCategories:Record<string,string>={PAPER:'Paper',STAMP_PAPER:'Stamp papers',STATIONERY:'Stationery',CONSUMABLE:'Consumables',OTHER:'Other'};
