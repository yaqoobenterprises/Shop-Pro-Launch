import {useState} from 'react';
import {formatPaisa} from '../../lib/money';
import {WorkspacePageHeader} from '../layout/WorkspacePageHeader';
import {Button} from '../common/Button';
export function InventoryDemo(){
 const [stock,setStock]=useState(24);const [orders,setOrders]=useState([{id:1,name:'Notebook',qty:2,amount:10000},{id:2,name:'Copy service',qty:10,amount:1000}]);
 const [notice,setNotice]=useState('');
 const sale=()=>{if(!stock)return;setStock(v=>v-1);setOrders(rows=>[{id:rows.length+1,name:'Notebook',qty:1,amount:5000},...rows]);setNotice('Sample sale saved · Stock updated');};
 return <div className="sp-workspace-page inventory-page"><WorkspacePageHeader view="inventory" actions={<Button disabled={!stock} onClick={sale}>New sample sale</Button>}/><p>Demo · Sample records</p>{notice&&<p role="status">{notice}</p>}
 <h2>Products</h2><ul className="inventory-list"><li><strong>Notebook</strong><span>{stock} pieces</span><span>{formatPaisa(5000)}</span></li><li><strong>Copy service</strong><span>1 sheet per copy</span><span>{formatPaisa(100)}</span></li></ul>
 <h2>Sample orders</h2><ul className="inventory-list">{orders.map(order=><li key={order.id}><strong>{order.name}</strong><span>{order.qty} units</span><span>{formatPaisa(order.amount)}</span></li>)}</ul></div>;
}
