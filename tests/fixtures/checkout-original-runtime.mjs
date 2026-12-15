import {checkoutOriginalFixture,canonicalRead} from './checkout-original.mjs';
export const checkoutOriginalKey=n=>`e1400000-0000-4000-8000-${String(n).padStart(12,'0')}`;
// Fictional immutable read history, NOT simulated successful mutations. Every
// writer name returns null, so registration/confirmation cannot succeed here.
export function checkoutOriginalRuntime(actor,standardAccount){
 const entries=new Map();
 for(const [n,kind,submitted]of [[1,'mixed',false],[2,'mixed',true],[3,'standard',false]]){
  const f=checkoutOriginalFixture(kind,submitted),text=JSON.stringify(f).replaceAll(f.identity.actor_user_id,actor).replaceAll(f.identity.request_id,checkoutOriginalKey(n));
  entries.set(checkoutOriginalKey(n),JSON.parse(text));
 }
 const account=entries.get(checkoutOriginalKey(1)).identity.account_id;
 return {account,handle(name,args){
  if(name==='read_mixed_kit_order_request'&&args.p_account===standardAccount)return {status:200,data:{account_id:standardAccount,actor_user_id:actor,request_id:args.p_request,read_only:true,order_ready:false,request:null}};
  if(args.p_account!==account||!['read_customer_order_intent','read_mixed_kit_order_request','list_customer_order_intents'].includes(name))return null;
  if(name==='list_customer_order_intents'){
   const items=[...entries.values()].map(f=>f.canonical.intent).sort((a,b)=>b.request_id.localeCompare(a.request_id)).map(i=>({request_id:i.request_id,registered_at:i.created_at,state:i.state,expected_total:i.payload.expected_total,line_count:i.labels.length,first_label:i.labels[0],order_id:i.confirmation?.order_id??null}));
   return {status:200,data:{account_id:account,actor_user_id:actor,read_only:true,items,next_cursor:null}};
  }
  if(args.p_request===checkoutOriginalKey(5))return {status:400,data:{code:'40001',message:'Synthetic original read unavailable'}};
  const f=entries.get(args.p_request);
  if(f)return {status:200,data:name==='read_customer_order_intent'?f.canonical:f.mixed};
  const empty={account_id:account,actor_user_id:actor,request_id:args.p_request,read_only:true,order_ready:false,request:null};
  return {status:200,data:name==='read_customer_order_intent'?canonicalRead(empty):empty};
 }};
}

