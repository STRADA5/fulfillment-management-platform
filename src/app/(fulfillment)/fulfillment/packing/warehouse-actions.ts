'use server';
import {prepareWarehousePacking,type WarehousePackingResult} from '@/lib/fulfillment-inventory/warehouse-packing';
export async function prepareWarehousePackingAction(_previous:WarehousePackingResult,form:FormData){
 const keys=['client','order','booking','provider','location','relationship','request'];
 return prepareWarehousePacking(Object.fromEntries(keys.map(k=>[k,form.getAll(k).length===1?form.get(k):null])));
}
