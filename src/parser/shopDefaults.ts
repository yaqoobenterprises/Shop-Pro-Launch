import type { SeedCategory } from './matcher';
export const GENERAL_SHOP_CATEGORIES: SeedCategory[] = [
 {id:'cat-other-income',name:'Other income',kind:'income',aliases:['OTHER INCOME'],unusualLimitPaisa:5000000},
 ...[['rent','Rent','RENT'],['utilities','Utilities','ELECTRICITY'],['transport','Transport','TRANSPORT'],['repairs','Repairs','REPAIR'],['supplies','Supplies','SUPPLIES'],['other-expense','Other expense','EXPENSE']].map(([id,name,alias])=>({id:`cat-${id}`,name,kind:'expense' as const,aliases:[alias],unusualLimitPaisa:5000000})),
];
