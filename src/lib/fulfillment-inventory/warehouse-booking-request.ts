import {WarehouseBookingOperation,bookingOperationScope,type BookingOperation} from './warehouse-booking-contracts';

type Store=Pick<Storage,'getItem'|'setItem'>;
const key=(client:string,order:string)=>`solseal:warehouse-request:${client}:${order}`;
export function readBookingRequest(store:Store,client:string,order:string):BookingOperation|null{
 const raw=store.getItem(key(client,order));if(raw===null)return null;
 if(raw.length>180000)throw Error('Incomplete saved warehouse request');
 const parsed=WarehouseBookingOperation.safeParse(JSON.parse(raw));if(!parsed.success)throw Error('Incomplete saved warehouse request');
 const s=bookingOperationScope(parsed.data);if(s.client!==client||s.order!==order)throw Error('Wrong saved warehouse request');
 return parsed.data;
}
export function persistBookingRequest(store:Store,op:BookingOperation){
 const parsed=WarehouseBookingOperation.parse(op),scope=bookingOperationScope(parsed),encoded=JSON.stringify(parsed);
 store.setItem(key(scope.client,scope.order),encoded);
 // A write is allowed only after its original recovery key and exact payload can be read back.
 if(store.getItem(key(scope.client,scope.order))!==encoded)throw Error('Warehouse request could not be saved');
 return parsed;
}
