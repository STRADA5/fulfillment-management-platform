// UI protocol only. Actual authority/SQL/audit/rollback proof is in native PG.
export function productPublicationProtocol({setup,tenant,actor,onPublished=()=>{}}) {
 const requests=new Map(),events=new Map(),versions=new Map(),stale=new Set();
 const canonical=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
 const fail=(code,message,status=400)=>({body:{code,message:'Synthetic '+message},status});
 const snapshot=product=>({owner_tenant_id:tenant,product_id:product.product_id,name:product.name,family_code:product.family_code,classification:product.classification,
  requires_age_gate:product.requires_age_gate,compliance_summary:product.compliance_summary,status:'draft',public_visible:false,pricing_mode:'standard',
  product_updated_at:versions.get(product.product_id)??product.updated_at??'2026-10-18T02:30:00.123456Z',packs:product.variants.map(v=>({variant_id:v.variant_id,sku:v.sku,units_per_pack:v.units_per_pack,
   price_cents:v.price_cents,currency:v.currency,status:'hidden',public_visible:false,updated_at:versions.get(product.product_id)??v.updated_at??'2026-10-18T02:30:00.123456Z',
   ...(product.variants.some(p=>p.inventory_only)?{inventory_only:!!v.inventory_only}:{}),
   ...(product.pricing_mode==='organization_tier'&&!v.inventory_only?{approved_pack_pricing:product.approved_prices[v.variant_id]}:{})})),
   ...(product.pricing_mode==='organization_tier'?{pricing_mode:'organization_tier'}:{}),...(product.specification_correction?{specification:structuredClone(product.specification_correction.specification),specification_revision_id:product.specification_correction.revision_id}:product.specification?{specification:structuredClone(product.specification)}:{})});
 return (name,args)=>{
  if(args.p_owner!==tenant)return fail('42501','wrong business',403);
  if(name==='read_fulfillment_product_publication_event'){
   const event=events.get(args.p_event);return event?{body:event}:fail('42501','unavailable evidence',403);
  }
  const product=setup.products.find(p=>p.product_id===args.p_product);if(!product)return fail('42501','unknown product',403);
  if(name==='read_fulfillment_product_publication'){
   if(product.pricing_mode==='organization_tier'&&product.variants.some(v=>!v.inventory_only&&!product.approved_prices[v.variant_id]))return fail('23514','fulfillment_publication_pack_pricing_unsupported');
   return product.status==='draft'?{body:snapshot(product)}:fail('23514','fulfillment_publication_initial_draft_required');
  }
  if(name!=='mark_fulfillment_product_catalog_ready')return fail('22023','unknown operation');
  const key=args.p_request,fingerprint=canonical(args),previous=requests.get(key),review=args.p_review;
  if(previous){
   if(previous.fingerprint!==fingerprint)return fail('23505','changed request',409);
   if(!previous.denied){previous.denied=true;return fail('42501','denied retry',403);}
   return {body:{...previous.result,replayed:true}};
  }
  if(review?.reference==='DENIED')return fail('42501','denied review',403);
  if(review?.reference==='STALE'&&!stale.has(product.product_id)){stale.add(product.product_id);versions.set(product.product_id,'2026-10-18T02:30:01.654321Z');return fail('40001','changed draft',409);}
  if(product.status!=='draft'||canonical(args.p_snapshot)!==canonical(snapshot(product)))return fail('40001','stale review',409);
  if(!review?.reference||!review?.notes||review.identity_checked!==true||review.prices_checked!==true||review.compliance_checked!==true)return fail('22023','review required');
  if(product.specification?(review.specification_checked!==true||!['staff_only','customer'].includes(review.specification_visibility)):('specification_checked' in review||'specification_visibility' in review))return fail('22023','source review required');
  const eventId=`00000000-0000-4000-8000-${String(5000+events.size).padStart(12,'0')}`,recorded='2026-10-18T02:31:00.123456Z';
  const result={owner_tenant_id:tenant,product_id:product.product_id,publication_event_id:eventId,actor_user_id:actor,recorded_at:recorded,status:'product_catalog_ready',product_status:'active',public_visible:true,
   snapshot:structuredClone(args.p_snapshot),inventory_changed:false,catalog_assigned:false,pricing_settings_changed:false,replayed:false,...(product.specification?{specification_visibility:review.specification_visibility}:{})};
  const event={id:eventId,owner_tenant_id:tenant,product_id:product.product_id,actor_user_id:actor,request_id:key,snapshot:structuredClone(args.p_snapshot),review:structuredClone(review),result,created_at:recorded};
  events.set(eventId,event);requests.set(key,{fingerprint,result,denied:false});
  product.status='active';product.variants=product.variants.map(v=>({...v,status:v.inventory_only?'hidden':'active'}));
  onPublished(product,event);
  // Deliberately untrustworthy post-commit response; not evidence of SQL behavior.
  return {body:review.reference.startsWith('RECOVER-')?null:result};
 };
}

