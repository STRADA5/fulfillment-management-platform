// UI protocol fixtures only. Native PostgreSQL proves actual authority and writes.
import {tierStamp} from './pack-tier-pricing.mjs';
export const pricingTenant='00000000-0000-4000-8000-000000090000';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const prices={1:137,6:613,10:983,12:1117};
export const pricingSetup={total:2,page:1,page_size:50,unclassified_product_count:0,products:['phone','tablet'].map((device,index)=>{
 const start=91000+index*100,family=`TIER${device.toUpperCase()}`,variants=[1,6,10,12].map(size=>({variant_id:id(start+size),units_per_pack:size,
  sku:`${family}-${size===1?'S1':`K${size}`}`,name:size===1?'Single':`Kit of ${size}`,price_cents:size*100,currency:'USD',status:'hidden',updated_at:tierStamp}));
 return {product_id:id(start),name:`Synthetic ${device} tier product`,slug:`synthetic-${device}-tier-product`,classification:'cosmetic',requires_age_gate:false,compliance_summary:'Synthetic UI only',
  status:'draft',family_code:family,pricing_mode:'organization_tier',updated_at:tierStamp,variants,
  approved_prices:Object.fromEntries(variants.filter(v=>v.units_per_pack!==6).map(v=>[v.variant_id,{price_event_id:id(start+20+v.units_per_pack),
   tier_2:{unit_price_cents:prices[v.units_per_pack],minimum_quantity:5,quantity_increment:5,maximum_quantity:25},tier_3:null}]))};
})};
for(const [index,name] of ['phone','tablet'].entries()){
 const start=93000+index*100,family=`INVTIER${name.toUpperCase()}`,variant=id(start+6);
 pricingSetup.products.push({product_id:id(start),name:`Synthetic ${name} inventory tier product`,slug:`synthetic-${name}-inventory-tier`,classification:'cosmetic',requires_age_gate:false,compliance_summary:'Fictional mixed-policy browser protocol',status:'draft',family_code:family,pricing_mode:'organization_tier',updated_at:tierStamp,
  variants:[{variant_id:id(start+1),units_per_pack:1,sku:`${family}-S1`,name:'Single',price_cents:0,currency:'USD',status:'hidden',updated_at:tierStamp,inventory_only:true},
   {variant_id:variant,units_per_pack:6,sku:`${family}-K6`,name:'Kit of 6',price_cents:600,currency:'USD',status:'hidden',updated_at:tierStamp}],
  approved_prices:{[variant]:{price_event_id:id(start+26),tier_2:{unit_price_cents:613,minimum_quantity:5,quantity_increment:5,maximum_quantity:25},tier_3:null}}});
}
pricingSetup.total=pricingSetup.products.length;
export function packTierPriceProtocol(actor){
 const requests=new Map(),events=new Map(),stale=new Set();
 const fail=(code,message,status=400)=>({body:{code,message},status});
 const canonical=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
 const snapshot=(product,variant)=>({owner_tenant_id:pricingTenant,product_id:product.product_id,variant_id:variant.variant_id,family_code:product.family_code,
  product_name:product.name,variant_name:variant.name,sku:variant.sku,units_per_pack:variant.units_per_pack,currency:'USD',classification:product.classification,
  requires_age_gate:product.requires_age_gate,compliance_summary:product.compliance_summary,product_status:product.status,variant_status:variant.status,product_visible:product.status==='active',variant_visible:variant.status==='active',
  base_price_cents:variant.price_cents,product_updated_at:product.updated_at,variant_updated_at:variant.updated_at,pricing_mode:'organization_tier',pricing_approved_by:actor,pricing_approval_reference:'SYNTHETIC-TIER-BASIS',pricing_created_at:tierStamp});
 return (name,args)=>{
  if(args.p_owner!==pricingTenant)return fail('42501','Synthetic wrong business',403);
  if(name==='read_fulfillment_pack_tier_price_event')return events.has(args.p_event)?{body:events.get(args.p_event)}:fail('42501','Synthetic unavailable evidence',403);
  const product=pricingSetup.products.find(p=>p.variants.some(v=>v.variant_id===args.p_variant)),variant=product?.variants.find(v=>v.variant_id===args.p_variant);
  if(!product||!variant)return fail('42501','Synthetic unknown pack',403);
  if(name==='read_fulfillment_pack_tier_price_review')return product.approved_prices[variant.variant_id]?fail('23514','fulfillment_pack_tier_initial_only'):{body:snapshot(product,variant)};
  if(name!=='approve_fulfillment_pack_tier_price')return fail('22023','Synthetic unknown operation');
  const fingerprint=canonical(args),previous=requests.get(args.p_request),review=args.p_review;
  if(previous){if(previous.fingerprint!==fingerprint)return fail('23505','Synthetic changed request',409);if(!previous.denied){previous.denied=true;return fail('42501','Synthetic denied retry',403);}return {body:{...previous.result,replayed:true}};}
  if(review?.reference==='DENIED')return fail('42501','Synthetic denied review',403);
  if(review?.reference==='STALE'&&!stale.has(variant.variant_id)){stale.add(variant.variant_id);product.updated_at=variant.updated_at='2026-10-18T03:30:01.654321Z';return fail('40001','Synthetic changed pack',409);}
  if(canonical(args.p_snapshot)!==canonical(snapshot(product,variant)))return fail('40001','Synthetic stale snapshot',409);
  if(!review?.identity_checked||!review?.prices_checked||!review?.package_rules_checked)return fail('22023','Synthetic missing checks');
  const eventId=id(92000+events.size),recorded='2026-10-18T03:31:00.123456Z';
  const result={owner_tenant_id:pricingTenant,variant_id:variant.variant_id,price_event_id:eventId,actor_user_id:actor,recorded_at:recorded,status:'pack_tier_price_recorded',snapshot:structuredClone(args.p_snapshot),
   terms:structuredClone(args.p_terms),inventory_changed:false,catalog_assigned:false,pricing_settings_changed:false,customer_consumption_supported:false,replayed:false};
  const event={id:eventId,owner_tenant_id:pricingTenant,variant_id:variant.variant_id,actor_user_id:actor,request_id:args.p_request,snapshot:structuredClone(args.p_snapshot),terms:structuredClone(args.p_terms),review:structuredClone(review),result,created_at:recorded};
  events.set(eventId,event);requests.set(args.p_request,{fingerprint,result,denied:false});product.approved_prices[variant.variant_id]={price_event_id:eventId,...structuredClone(args.p_terms)};
  return {body:review.reference.startsWith('RECOVER-')?null:result};
 };
}

