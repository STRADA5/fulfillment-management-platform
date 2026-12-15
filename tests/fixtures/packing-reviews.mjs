// Fictional recovery transport only. Native PostgreSQL tests prove the real
// transactions. These records never mutate the independent scanner protocol.
import {makePackingVerification,packId,packingResult} from './packing.mjs';
export function packingReviewFixture(order=2100,n=1,status='prepared'){
 const s=makePackingVerification(order),l=s.lines[(n+1)%4];
 const input={reservation_id:l.reservation_id,order_item_id:l.order_item_id,variant_id:l.variant_id,batch_id:l.batch_id,sku:l.sku,
  expected_packed_packages:l.packed_packages,expected_reservation_updated_at:l.reservation_updated_at,expected_item_updated_at:l.item_updated_at,
  expected_batch_updated_at:l.batch_updated_at,expected_balance_version:l.balance_version,expected_link_version:s.linked_order_version,identity_checked:true,lot_checked:true};
 const i={id:packId(order+10000+n),owner_tenant_id:s.owner_tenant_id,order_id:s.order_id,custodian_provider_id:null,location_id:s.location_id,
  actor_user_id:packId(99),request_id:packId(order+20000+n),audit_id:packId(order+30000+n),created_at:`2026-10-17T20:00:30.${String(n).padStart(6,'0')}Z`,input,snapshot:s,terminal:null};
 if(status==='saved'){
  const e=packingResult(structuredClone(s),input,i.request_id);
  i.terminal={status:'saved',packing_event_id:e.event_id,result:e.result,reason:null,audit_id:null,created_at:'2026-10-17T20:01:00.123456Z'};
 }else if(status==='abandoned')i.terminal={status:'abandoned',packing_event_id:null,result:null,reason:'Original physical review withdrawn',audit_id:packId(order+40000+n),created_at:'2026-10-17T20:01:00.123456Z'};
 return i;
}
export function packingReviewProtocol({snapshotFor=null}={}){
 const records=[2100,2200].flatMap(order=>Array.from({length:53},(_,n)=>packingReviewFixture(order,n+1,n===1?'saved':n===2?'abandoned':'prepared')));
 const failedReads=new Map(),abandonments=[];
 return {
  records,abandonments,
  recordPackingTerminal(event){
   const i=records.find(i=>i.request_id===event.request_id);if(!i||i.terminal)throw Error('Synthetic original review is not prepared');
   i.terminal={status:'saved',packing_event_id:event.event_id,result:structuredClone(event.result),reason:null,audit_id:null,created_at:event.recorded_at.replace('+00:00','Z')};
   failedReads.set(i.request_id,2);
  },
  handle(name,p){
   if(name==='register_fulfillment_packing_intent'&&!snapshotFor)return null;
   if(!['list_fulfillment_packing_intents','read_fulfillment_packing_intent','abandon_fulfillment_packing_intent','register_fulfillment_packing_intent'].includes(name))return null;
   if(p.p_owner!==packId(1)||![packId(2100),packId(2200)].includes(p.p_order))return {body:{code:'42501',message:'Synthetic review authority denied'},status:403};
   const all=records.filter(i=>i.owner_tenant_id===p.p_owner&&i.order_id===p.p_order).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),base={owner_tenant_id:p.p_owner,order_id:p.p_order,actor_user_id:packId(99),read_only:true,inventory_changed:false};
   const intent=all.find(i=>i.request_id===p.p_request);
   if(name==='register_fulfillment_packing_intent'){
    const equal=(a,b)=>JSON.stringify(a,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)===JSON.stringify(b,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
    const s=snapshotFor(p.p_order),l=s?.lines.find(l=>l.reservation_id===p.p_data?.reservation_id);
    const expected=l?{reservation_id:l.reservation_id,order_item_id:l.order_item_id,variant_id:l.variant_id,batch_id:l.batch_id,sku:l.sku,expected_packed_packages:l.packed_packages,expected_reservation_updated_at:l.reservation_updated_at,expected_item_updated_at:l.item_updated_at,expected_batch_updated_at:l.batch_updated_at,expected_balance_version:l.balance_version,expected_link_version:s.linked_order_version,identity_checked:true,lot_checked:true}:null;
    if(!s||p.p_custodian!==s.custodian_provider_id||p.p_location!==s.location_id||!l||l.remaining_packages<1||!equal(intent?.input??expected,p.p_data))return {body:{code:'40001',message:'Synthetic exact review rejected'},status:409};
    if(intent)return {body:structuredClone({...base,request_id:p.p_request,intent})};
    if(typeof p.p_request!=='string'||!/^\w{8}-\w{4}-4\w{3}-[89ab]\w{3}-\w{12}$/i.test(p.p_request))return {body:{code:'22023'},status:400};
    const created={id:'c'+p.p_request.slice(1),owner_tenant_id:s.owner_tenant_id,order_id:s.order_id,custodian_provider_id:s.custodian_provider_id,location_id:s.location_id,actor_user_id:packId(99),request_id:p.p_request,audit_id:'b'+p.p_request.slice(1),created_at:'2026-10-19T23:59:59.100000Z',input:structuredClone(p.p_data),snapshot:structuredClone(s),terminal:null};
    records.push(created);failedReads.set(p.p_request,2);return {body:structuredClone({...base,request_id:p.p_request,intent:created})};
   }
   if(name==='abandon_fulfillment_packing_intent'){
    if(!intent||intent.terminal?.status==='saved'||typeof p.p_reason!=='string'||!p.p_reason.length||p.p_reason.trim()!==p.p_reason||/[\p{Cc}\u2028\u2029]/u.test(p.p_reason)||p.p_reason.length>120||intent.terminal&&intent.terminal.reason!==p.p_reason)return {body:{code:'23514',message:'Synthetic abandonment rejected'},status:400};
    if(!intent.terminal){intent.terminal={status:'abandoned',packing_event_id:null,result:null,reason:p.p_reason,audit_id:packId(Number.parseInt(intent.id.slice(-12),10)+50000),created_at:'2026-10-19T23:59:59.123456Z'};abandonments.push(structuredClone(intent));
     // Exercise a committed-but-unverified result, then a denied retry read.
     failedReads.set(intent.request_id,2);
    }
    return {body:structuredClone({...base,request_id:p.p_request,intent})};
   }
   if(name==='read_fulfillment_packing_intent'){
    const failures=failedReads.get(p.p_request)??0;if(failures){failedReads.set(p.p_request,failures-1);return {body:{code:'42501',message:'PRIVATE_SYNTHETIC_READ_FAILURE'},status:403};}
    return {body:structuredClone({...base,request_id:p.p_request,intent:intent??null})};
   }
   const remaining=all.filter(i=>!p.p_after||i.id>p.p_after),items=remaining.slice(0,50).map(i=>({id:i.id,request_id:i.request_id,sku:i.input.sku,status:i.terminal?.status??'prepared',created_at:i.created_at}));
   return {body:{...base,items,next_cursor:remaining.length>50?items.at(-1).id:null}};
  }
 };
}

