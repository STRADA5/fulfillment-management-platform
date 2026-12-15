'use server';
import {recordWarehouseDispatch} from '@/lib/fulfillment-inventory/warehouse-dispatch';
import type {DispatchResult} from '@/lib/fulfillment-inventory/warehouse-dispatch-contracts';
export async function recordWarehouseDispatchAction(_previous:DispatchResult,form:FormData):Promise<DispatchResult>{
 const one=(key:string)=>form.getAll(key).length===1?form.get(key):null;
 let review;try{const raw=one('review');if(typeof raw!=='string'||raw.length>180000)throw Error();review=JSON.parse(raw);}catch{return{error:'Reopen this order’s shipping review.'};}
 return recordWarehouseDispatch({client:one('client'),order:one('order'),booking:one('booking'),reviewer:one('reviewer'),request:one('request'),review,
  carrier:one('carrier'),tracking:one('tracking'),dispatched:one('dispatched')==='yes'});
}
