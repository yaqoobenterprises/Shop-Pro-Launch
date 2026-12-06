export interface InventoryItem { id:string; name:string; sku:string; category:string; unit:string; quantity:string; minimum:string; costMinor:string|null; priceMinor:string; notes:string; active:boolean; version:number }
export interface InventoryPage { rows:InventoryItem[]; hasMore:boolean; cursor:{name:string;id:string}|null; summary:{items:string;low:string;valueMinor:string|null}; asOf:string }
export type InventoryAction='CREATE'|'EDIT'|'IN'|'OUT'|'COUNT'|'ARCHIVE'|'RESTORE';
export interface InventoryMovement { sequence:string; kind:string; change:string; balance:string; note:string; at:string }
export interface InventoryHistory { rows:InventoryMovement[]; hasMore:boolean }
