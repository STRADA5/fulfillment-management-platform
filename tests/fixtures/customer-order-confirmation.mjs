export const id=n=>`ed430000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const lines=()=>[{variant_id:id(4),batch_id:id(5),quantity:2}];
export const confirmation=()=>({order_id:id(6),tenant_id:id(7),account_id:id(2),actor_user_id:id(3),request_id:id(1),audit_id:id(8),created_at:'2026-10-18T14:30:00.123456Z',
 payload:{input_lines:lines(),lines:[{...lines()[0],product_id:id(9),product_name:'Fictional product',variant_name:'Kit of 6',sku:'FICTIONAL-K6',unit_price_cents:600,total_cents:1200}],notes:'Fictional note',portal:'synthetic',expected_total:1320},
 snapshot:{order_id:id(6),order_number:'WEB-FICTIONAL',currency:'USD',subtotal_cents:1200,shipping_cents:100,tax_cents:20,total_cents:1320,order_status_at_submission:'awaiting_payment',payment_status_at_submission:'pending',linked_order_id:id(10),source_location_id:id(11),provider_id:null,workflow:'local',hold_code_at_submission:'payment_review'}});
export const read=()=>({account_id:id(2),actor_user_id:id(3),request_id:id(1),read_only:true,confirmation:confirmation()});
export const form=()=>{const f=new FormData();for(const[k,v]of Object.entries({requestId:id(1),actorId:id(3),accountId:id(2),portal:'synthetic',expectedTotal:'1320',lines:JSON.stringify(lines()),notes:'Fictional note',orderIntent:'product_purchase'}))f.set(k,v);return f;};

