import 'server-only';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {categoryFilter} from './categories';
import {SharedStockView} from './shared-stock-view';
export async function readSharedStockView(tenant:string,category:unknown,query:unknown,page:unknown){
 z.uuid().parse(tenant);
 const q=typeof query==='string'?query:'';
 const p=typeof page==='string'&&/^[1-9][0-9]{0,5}$/.test(page)?Number(page):1;
 if(q.length>100)return null;
 const c=categoryFilter(category),{client}=await getFulfillmentAccessSession();
 try{
  const r=await client.rpc('read_fulfillment_shared_stock',{p_client:tenant,p_category:c,p_query:q,p_page:p}),v=SharedStockView.safeParse(r.data);
  return !r.error&&v.success&&v.data.client_id===tenant&&v.data.category===c&&v.data.query===q&&v.data.page===p?v.data:null;
 }catch{return null;}
}
