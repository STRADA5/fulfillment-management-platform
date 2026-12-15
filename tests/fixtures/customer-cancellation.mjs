import {id} from './customer-order-confirmation.mjs';
export {id};
export const cancellation=()=>({order_id:id(6),tenant_id:id(7),account_id:id(2),actor_user_id:id(3),request_id:id(20),
 submission_request_id:id(1),order_number:'WEB-FICTIONAL',portal:'synthetic',linked_order_id:id(10),cancellation_event_id:id(22),audit_id:id(21),created_at:'2026-10-18T14:40:00.123456Z',
 snapshot:{order_status_at_cancellation:'cancelled',payment_status_at_cancellation:'pending',linked_status_at_cancellation:'cancelled',hold_code_at_cancellation:null,currency:'USD',total_cents:1320,
  source_location_id:id(11),provider_id:null,workflow:'local',payment_transaction_count:0,shipment_count:0},
 released_lines:[{reservation_id:id(24),order_item_id:id(25),variant_id:id(4),batch_id:id(5),quantity:2,product_name:'Fictional product',variant_name:'Kit of 6',sku:'FICTIONAL-K6',release_ledger_id:id(23)}]});
export const read=()=>({account_id:id(2),order_id:id(6),actor_user_id:id(3),read_only:true,observed_at:'2026-10-18T14:41:00.123456Z',cancellation:cancellation()});
export const form=()=>{const f=new FormData();for(const[k,v]of Object.entries({accountId:id(2),orderId:id(6),actorId:id(3),requestId:id(20),confirm:'yes'}))f.set(k,v);return f;};

