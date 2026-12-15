// Fictional compiled-browser transport only. Real atomicity, authorization and
// concurrent abandonment/submission are tested against temporary PostgreSQL.
import {isDeepStrictEqual} from 'node:util';
export function customerOrderIntentProtocol({account,actor,tenant,catalog,orders,onAvailable=()=>{},onUnavailable=()=>{}}){
 const rows=new Map();let sequence=0;
 const uuid=n=>`e0460000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const denied=(code='42501',message='Synthetic request unavailable')=>({body:{code,message},status:code==='40001'?409:403});
 const result=body=>({body,status:200});
 const doc=key=>{
  const row=rows.get(key);if(!row)return null;
  const order=orders.get(key),submitted=order?.proof;
  return structuredClone({...row,state:submitted?'submitted':row.state,confirmation:submitted??null,closure:submitted?{account_id:account,request_id:key,actor_user_id:actor,disposition:'submitted',order_id:submitted.order_id,audit_id:submitted.audit_id,created_at:submitted.created_at}:row.closure});
 };
 const guardSubmission=(key,input)=>{const row=rows.get(key);return !row?null:row.state==='abandoned'||!isDeepStrictEqual(row.payload,input)?denied('23505','Synthetic closed or mismatched original request'):null;};
 function handle(name,p){
  if(!['register_customer_order_intent','read_customer_order_intent','list_customer_order_intents','abandon_customer_order_intent'].includes(name))return null;
  if(p.p_account!==account)return denied();
  if(name==='read_customer_order_intent'){
   if(p.p_request==='00000000-0000-4000-8000-000000000991')return denied('40001','Synthetic busy original request');
   onAvailable();return result({account_id:account,actor_user_id:actor,request_id:p.p_request,read_only:true,observed_at:'2026-10-18T15:00:00.123456Z',intent:doc(p.p_request)});
  }
  if(name==='list_customer_order_intents'){
   const sorted=[...rows.keys()].map(doc).sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.request_id.localeCompare(a.request_id));
   const filtered=sorted.filter(r=>!p.p_before_at||r.created_at<p.p_before_at||(r.created_at===p.p_before_at&&r.request_id<p.p_before_request));
   const items=filtered.slice(0,50).map(r=>({request_id:r.request_id,registered_at:r.created_at,state:r.state,expected_total:r.payload.expected_total,line_count:r.labels.length,first_label:r.labels[0],order_id:r.confirmation?.order_id??null})),last=items.at(-1);
   return result({account_id:account,actor_user_id:actor,read_only:true,items,next_cursor:filtered.length>50?{registered_at:last.registered_at,request_id:last.request_id}:null});
  }
  if(name==='abandon_customer_order_intent'){
   const row=rows.get(p.p_request);if(!row||orders.has(p.p_request))return denied('23505','Synthetic request cannot be abandoned');
   const replayed=row.state==='abandoned';row.state='abandoned';row.closure??={account_id:account,request_id:p.p_request,actor_user_id:actor,disposition:'abandoned',order_id:null,audit_id:uuid(++sequence),created_at:'2026-10-18T14:59:00.123456Z'};
   return result({status:'intent_abandoned',account_id:account,actor_user_id:actor,request_id:p.p_request,replayed});
  }
  let row=rows.get(p.p_request);const replayed=!!row;
  if(row&&!isDeepStrictEqual(row.payload,p.p_input))return denied('23505','Synthetic original request conflict');
  if(!row){
   const input=p.p_input;if(orders.has(p.p_request)||!input||input.portal!=='synthetic'||!Array.isArray(input.lines)||input.lines.length!==1)return denied();
   const labels=input.lines.map(line=>{const product=catalog.find(item=>item.variant_id===line.variant_id&&item.batch_id===line.batch_id);return product&&Number.isInteger(line.quantity)&&line.quantity>=product.minimum_quantity&&line.quantity<=Math.min(product.quantity_available,product.maximum_quantity)?{...line,product_name:product.product_name,variant_name:product.variant_name,sku:product.sku,...(product.customer_specification?{customer_specification:structuredClone(product.customer_specification)}:{})}:null;});
   if(labels.some(item=>!item))return denied('23514','Synthetic unavailable packages');
   sequence++;row={account_id:account,request_id:p.p_request,actor_user_id:actor,tenant_id:tenant,payload:structuredClone(input),labels,audit_id:uuid(sequence),created_at:new Date(Date.UTC(2026,9,18,14,29,0,sequence)).toISOString().replace('Z','000Z'),state:'prepared',closure:null,confirmation:null};rows.set(p.p_request,row);
   if(input.notes?.startsWith('REGISTER-RECOVER-')){onUnavailable();return result(null);}
  }
  return result({status:'intent_registered',account_id:account,actor_user_id:actor,request_id:p.p_request,replayed});
 }
 return {handle,guardSubmission};
}

