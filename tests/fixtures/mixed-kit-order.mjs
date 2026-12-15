import {loadProduction} from '../helpers/load-production.mjs';
import {mixedKitInput,mixedKitId as id} from './mixed-kit-minimum.mjs';
const {evaluateBoundMixedKitPolicy}=loadProduction('lib/customer-portal/mixed-kit-policy-binding.ts');
export function mixedKitOrderFixture(submitted=false){
 const {policy,context,catalog,lines}=mixedKitInput();
 const dependencies={owner_version:'0',portal_version:'1',pricing_version:'2',source_context:{id:context.source_location_id,name:'Synthetic source',
  provider_id:null,operator_tenant_id:null,relationship_id:null,versions:{location:context.source_version,provider:null,operator:null,provider_service:null,relationship:null,service:null}}};
 const current={status:'context_resolved',read_only:true,order_ready:false,actor_user_id:id(99),account_id:context.account_id,context,catalog,lines,dependencies};
 const record={policy,binding:structuredClone({context,dependencies})};
 const items=lines.map((line,n)=>({...line,catalog_id:id(50+n),catalog_version:1,product_id:catalog[n].product_id,units_per_pack:catalog[n].units_per_pack,
  pack_price_event_id:catalog[n].pack_price_event_id,unit_price_cents:100,minimum_quantity:1,quantity_increment:1,maximum_quantity:10,
  product_name:'Synthetic product',variant_name:`Kit ${catalog[n].units_per_pack}`,sku:`SYNTH-K${catalog[n].units_per_pack}`}));
 const input={lines,expected_total:400,notes:null,portal:'synthetic-shop'};
 const review={status:'mixed_order_review',read_only:true,order_ready:false,input,
  policy_context:{status:'mixed_kit_policy_resolved',read_only:true,order_ready:false,current_context:current,record,evaluation:evaluateBoundMixedKitPolicy(record,current)},
  items,totals:{subtotal_cents:400,shipping_cents:0,tax_cents:0,total_cents:400}};
 const identity={account_id:context.account_id,request_id:id(70),actor_user_id:current.actor_user_id};
 const labels=items.map(it=>({variant_id:it.variant_id,batch_id:it.batch_id,quantity:it.quantity,product_name:it.product_name,variant_name:it.variant_name,sku:it.sku}));
 const base={...identity,tenant_id:context.owner_tenant_id,payload:input,labels,audit_id:id(71),created_at:'2026-10-24T09:30:00.123456Z',state:'prepared',closure:null,confirmation:null};
 const read={...identity,read_only:true,order_ready:false,request:{base_intent:base,review,policy_event_id:policy.policy_id,confirmation:null}};
 if(submitted){
  const confirmation={...identity,tenant_id:base.tenant_id,order_id:id(73),audit_id:id(74),created_at:'2026-10-24T09:31:00.123456Z',
   payload:{...input,input_lines:lines,lines:items.map(it=>({...labels[items.indexOf(it)],product_id:it.product_id,unit_price_cents:100,total_cents:100*it.quantity,
    pricing_basis:'registered_pack_tier',pack_price_event_id:it.pack_price_event_id,pricing_tier:'tier_2'}))},
   snapshot:{order_id:id(73),order_number:'SYNTH-ORDER',currency:'USD',subtotal_cents:400,shipping_cents:0,tax_cents:0,total_cents:400,
    order_status_at_submission:'awaiting_payment',payment_status_at_submission:'pending',linked_order_id:id(75),source_location_id:context.source_location_id,
    provider_id:null,workflow:'local',hold_code_at_submission:'payment_review'}};
  base.state='submitted';base.closure={...identity,disposition:'submitted',order_id:confirmation.order_id,audit_id:confirmation.audit_id,created_at:confirmation.created_at};
  base.confirmation=confirmation;read.request.confirmation=structuredClone(confirmation);
 }
 return {identity,review,read};
}

