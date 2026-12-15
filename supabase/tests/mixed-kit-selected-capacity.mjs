import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {catalogJson as q} from './reviewed-catalog-helper.mjs';
import {assertLocalRoot} from './helpers/postgrest-local.mjs';
import {syntheticMixedKitSpecification} from './helpers/mixed-kit-long-specifications.mjs';

// A fixed generated native sample, not a business maximum or imported catalog.
export function assertSelectedCapacityFlags(env){
 if(env.STRADA_SELECTED_CAPACITY_CHECKS!=='1')return;
 assert.equal(env.STRADA_LONG_SPEC_CHECKS,'1','Selected-capacity checks require canonical long specifications.');
 for(const flag of ['STRADA_CATALOG_SCALE_CHECKS','STRADA_LARGE_BROWSER_CHECKS','STRADA_POSTGREST_CHECKS','STRADA_POSTGREST_BROWSER'])assert.notEqual(env[flag],'1','Selected-capacity checks are a separate native cohort.');
}
export function selectedCapacityFamily(index){
 assert.ok(Number.isInteger(index)&&index>=0&&index<16);
 return {name:`Synthetic capacity family ${index}`,slug:`synthetic-capacity-family-${index}`,family_code:`CAPACITY${index}`,classification:'cosmetic',requires_age_gate:false,
  packs:[1,6,10,12].map(size=>({units_per_pack:size,price_cents:size*100})),
  specification:{...syntheticMixedKitSpecification(index%3),source_reference:`SYNTHETIC-STAFF-ONLY-SOURCE-CAPACITY-${index}`}};
}
export function selectCapacityVariants(items,count){
 assert.ok(Number.isInteger(count)&&count>=4&&count<=50);
 const unique=[...new Map(items.map(it=>[it.variant_id,it])).values()];
 assert.ok(unique.length>=count);
 // Include early and late choices without selecting two lots of a variant.
 const chosen=[unique.at(-1),...unique.slice(0,count-1)];
 assert.equal(new Set(chosen.map(it=>it.variant_id)).size,count);
 assert.deepEqual([...new Set(chosen.map(it=>it.units_per_pack))].sort((a,b)=>a-b),[6,10,12]);
 return chosen;
}

export async function seedSelectedCapacityCatalog({adapter,fixture:f,root}){
 assertLocalRoot(root);assert.ok(f.longSpecifications);let checks=0;
 const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 const identity=actor=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const seller=identity(f.seller),buyer=identity(f.buyer);
 const commerceState=()=>scalar(`select md5(jsonb_build_array(
  (select jsonb_agg(to_jsonb(x) order by id) from public.orders x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.order_inventory_reservations x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.payment_transactions x),
  (select jsonb_agg(to_jsonb(x) order by account_id,request_id) from app_private.customer_order_intents x),
  (select jsonb_agg(to_jsonb(x) order by account_id,request_id) from app_private.mixed_kit_order_intents x))::text);`);
 const beforeSetupCommerce=await commerceState();
 for(let n=0;n<16;n++){
  const source=selectedCapacityFamily(n),draft=parse(await adapter.exec(seller+`select public.create_fulfillment_product_draft('${f.owner}',${q(source)},gen_random_uuid());`));eq(draft.variants.length,4);
  const packs=[];for(const pack of draft.variants){
   const terms={tier_2:{unit_price_cents:2100+n*10+pack.units_per_pack,minimum_quantity:1,quantity_increment:1,maximum_quantity:25},tier_3:null};
   const snapshot=parse(await adapter.exec(seller+`select public.read_fulfillment_pack_tier_price_review('${f.owner}','${pack.variant_id}');`));
   await adapter.exec(seller+`select public.approve_fulfillment_pack_tier_price('${f.owner}','${pack.variant_id}',${q(snapshot)},${q(terms)},'{"reference":"SYNTHETIC-CAPACITY-PRICE","notes":"Generated independent package terms","identity_checked":true,"prices_checked":true,"package_rules_checked":true}',gen_random_uuid());`);
   packs.push({...pack,terms:terms.tier_2});
  }
  const publication=parse(await adapter.exec(seller+`select public.read_fulfillment_product_publication('${f.owner}','${draft.product_id}');`));deep(publication.specification,source.specification);
  const published=parse(await adapter.exec(seller+`select public.mark_fulfillment_product_catalog_ready('${f.owner}','${draft.product_id}',${q(publication)},'{"reference":"SYNTHETIC-CAPACITY-PUBLICATION","notes":"Generated complete source and independent terms","identity_checked":true,"prices_checked":true,"compliance_checked":true,"specification_checked":true,"specification_visibility":"customer"}',gen_random_uuid());`));eq(published.specification_visibility,'customer');
  for(const pack of packs){f.longSpecifications[pack.variant_id]={text:source.specification.text,publication_event_id:published.publication_event_id};if(pack.units_per_pack!==1)for(let lot=0;lot<2;lot++)await f.syntheticReceive(pack);}
  if((n+1)%4===0)console.log(`Selected-capacity setup: ${n+1} generated reviewed families.`);
 }
 await f.refreshPolicy();eq(await commerceState(),beforeSetupCommerce);
 const {MixedKitCartDiscoverySchema}=loadProduction('lib/customer-portal/mixed-kit-cart-contracts.ts');
 const pages=[];let after=null;do{const page=parse(await adapter.exec(buyer+`select public.read_mixed_kit_cart('${f.account}',${after?`'${after}'`:'null'});`));ok(MixedKitCartDiscoverySchema.safeParse(page).success);pages.push(page);after=page.next_cursor;}while(after);
 const items=pages.flatMap(p=>p.catalog);eq(items.length,110);eq(pages.length,11);eq(new Set(items.map(it=>it.variant_id)).size,52);
 for(const it of items){deep(it.customer_specification,f.longSpecifications[it.variant_id]);eq(it.customer_specification.text.length,4000);eq(it.quantity_available,30);}
 const metadata={assertions:checks,new_families:16,eligible_choices:110,distinct_variants:52,pages:11,public_text_chars:4000,orders_reservations_intents_payments_unchanged:true};
 f.originalBrowserCatalog=metadata;console.log(JSON.stringify({original_browser_catalog_setup:metadata}));return {...metadata,catalog_pages:pages,items};
}

export async function runMixedKitSelectedCapacity({adapter,fixture:f,root}){
 assertLocalRoot(root);assert.ok(f.longSpecifications);let checks=0;
 const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 const identity=actor=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const seller=identity(f.seller),buyer=identity(f.buyer);
 const businessState=()=>scalar(`select md5(jsonb_build_array(
  (select jsonb_agg(to_jsonb(x) order by id) from public.batches x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_balances x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.orders x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.order_inventory_reservations x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.payment_transactions x),
  (select jsonb_agg(to_jsonb(x) order by account_id,request_id) from app_private.customer_order_intents x),
  (select jsonb_agg(to_jsonb(x) order by account_id,request_id) from app_private.mixed_kit_order_intents x))::text);`);
 const setup=await seedSelectedCapacityCatalog({adapter,fixture:f,root});checks+=setup.assertions;
 const pages=setup.catalog_pages,items=setup.items;
 const {MixedKitOrderReviewSchema}=loadProduction('lib/customer-portal/mixed-kit-order-contracts.ts');
 const c=loadProduction('lib/customer-portal/mixed-kit-cart-review-contracts.ts');
 const codec=loadProduction('lib/customer-portal/mixed-kit-original-transport.ts');
 const calls=[],invalidations=[];let loseRegistration=false,loseProof=false,denyProof=false,loseConfirmation=false;
 const rpc=async(name,args)=>{
  calls.push(name);assert.ok(['review_mixed_kit_order','register_mixed_kit_order','read_mixed_kit_order_request','confirm_mixed_kit_order'].includes(name));
  if(name==='read_mixed_kit_order_request'&&denyProof){denyProof=false;return {data:null,error:{code:'40001'}};}
  let sql;
  if(name==='review_mixed_kit_order')sql=`select public.review_mixed_kit_order('${args.p_account}',${q(args.p_input)});`;
  else if(name==='register_mixed_kit_order')sql=`select public.register_mixed_kit_order('${args.p_account}','${args.p_request}',${q(args.p_review)});`;
  else sql=`select public.${name}('${args.p_account}','${args.p_request}');`;
  // Database failures propagate; only the deliberate lost response is simulated.
  const data=parse(await adapter.exec(buyer+sql));
  if(name==='register_mixed_kit_order'&&loseRegistration){loseRegistration=false;denyProof=loseProof;throw Error('Synthetic lost registration response');}
  if(name==='confirm_mixed_kit_order'&&loseConfirmation){loseConfirmation=false;denyProof=true;throw Error('Synthetic lost confirmation response');}
  return {data,error:null};
 };
 const mocks={'./data':{getCustomerPortalSession:async()=>({user:{id:f.buyer},client:{rpc}})},'next/cache':{revalidatePath:path=>invalidations.push(path)}};
 const cart=loadProduction('app/order/mixed-kit-cart-actions.ts',mocks),actions=loadProduction('app/order/mixed-kit-actions.ts',mocks);
 const request=loadProduction('lib/customer-portal/mixed-kit-request-contracts.ts');
 const scope={account_id:f.account,actor_user_id:f.buyer},samples=[],codecSamples=[],initial=await businessState();let positive;
 for(const count of [28,40,50]){
  const chosen=selectCapacityVariants(items,count),draft={pages,selection:chosen.map(it=>({catalog_id:it.id,quantity:1})),notes:'SYNTHETIC-CANONICAL-SELECTED-CAPACITY'};
  const form=c.mixedKitCartReviewForm(draft),prepared=c.parseMixedKitCartReviewForm(form);eq(prepared.status,'reviewable');
  const canonical=parse(await adapter.exec(buyer+`select public.review_mixed_kit_order('${f.account}',${q(prepared.input)});`));
  ok(MixedKitOrderReviewSchema.safeParse(canonical).success);deep(c.checkedMixedKitCartReview(canonical,prepared),canonical);
  for(const line of canonical.items)deep(line.customer_specification,f.longSpecifications[line.variant_id]);
  // Complete current review and exact chosen wire must round trip before
  // a fresh key exists; the old legacy builder is never rewritten.
  const complete=JSON.stringify(canonical),encoded=codec.encodeMixedKitOriginalTransport(canonical);
  eq(encoded.status,'ready');eq(encoded.kind,count===50?'text_dictionary_v1':'legacy_json');eq(encoded.serialized_review,complete);
  const expanded=codec.decodeMixedKitOriginalTransport(encoded.serialized_transport);
  eq(expanded.status,'ready');deep(expanded.review,canonical);eq(expanded.serialized_review,complete);eq(JSON.stringify(canonical),complete);
  codecSamples.push({selected_lines:count,full_original_chars:complete.length,candidate_wire_chars:encoded.serialized_transport.length,candidate_wire_utf8_bytes:Buffer.byteLength(encoded.serialized_transport),kind:encoded.kind,full_json_roundtrip_exact:true});
  const transport=c.preflightMixedKitRegistration(scope,canonical),reviewChars=JSON.stringify(canonical).length;
  eq(transport.status,'ready');
  calls.length=0;const action=await cart.reviewMixedKitCartAction({},form);deep(calls,['review_mixed_kit_order']);
  if(transport.status==='too_large'){eq(action.transport_unavailable,true);eq(action.review,undefined);ok(action.error);}
  else {deep(action.review,canonical);eq(action.transport_unavailable,undefined);positive={canonical,chosen,reviewChars};}
  eq(await businessState(),initial);eq(invalidations.length,0);
  samples.push({selected_lines:count,physical_kits:count,fresh_chars:form.get('draft').length,fresh_utf8_bytes:Buffer.byteLength(form.get('draft')),complete_review_chars:reviewChars,transport:transport.status});
 }
 eq(samples[0].transport,'ready');eq(samples.at(-1).transport,'ready');ok(positive);
 const key={...scope,request_id:randomUUID()},wire=c.preflightMixedKitRegistration(scope,positive.canonical),form=c.mixedKitFreshRegistrationForm(key,positive.canonical,wire.serialized_transport),original=form.get('review');
 eq(original,wire.serialized_transport);deep(c.parseMixedKitRegistrationForm(form),{scope:key,review:positive.canonical});
 // Well-shaped but forged public text reaches the unchanged authenticated
 // gateway as full strings and must not register or leave partial state.
 const forged=c.mixedKitFreshRegistrationForm({...key,request_id:randomUUID()},positive.canonical,wire.serialized_transport),changed=JSON.parse(forged.get('review'));
 changed.texts[0]='F'+changed.texts[0].slice(1);forged.set('review',JSON.stringify(changed));calls.length=0;
 const beforeForged=await businessState(),rejected=await cart.registerMixedKitCartAction({},forged);
 eq(rejected.uncertain,true);eq(rejected.document,undefined);eq(await businessState(),beforeForged);eq(invalidations.length,0);
 deep(calls,['register_mixed_kit_order','read_mixed_kit_order_request']);
 const stock=()=>Promise.all(positive.chosen.map(it=>scalar(`select quantity_available from public.batches where id='${it.batch_id}';`)));
 deep(await stock(),positive.chosen.map(()=> '30'));
 calls.length=0;invalidations.length=0;loseRegistration=true;loseProof=true;
 const unknown=await cart.registerMixedKitCartAction({},form);eq(unknown.uncertain,true);eq(unknown.document,undefined);deep(calls,['register_mixed_kit_order','read_mixed_kit_order_request']);eq(invalidations.length,0);
 deep(await stock(),positive.chosen.map(()=> '30'));const registeredState=await businessState();calls.length=0;
 const recovered=await actions.inspectMixedKitRequestAction({},request.mixedKitRequestForm(key));eq(recovered.document.request.base_intent.state,'prepared');deep(recovered.document.request.review,positive.canonical);
 deep(calls,['read_mixed_kit_order_request']);eq(await businessState(),registeredState);
 calls.length=0;deep((await cart.registerMixedKitCartAction({},form)).document,recovered.document);eq(await businessState(),registeredState);
 deep(calls,['register_mixed_kit_order','read_mixed_kit_order_request']);eq(form.get('review'),original);
 invalidations.length=0;calls.length=0;loseConfirmation=true;
 const uncertainOrder=await actions.confirmMixedKitRequestAction({},request.mixedKitRequestForm(key,true));eq(uncertainOrder.uncertain,true);eq(uncertainOrder.document,undefined);eq(invalidations.length,0);
 deep(calls,['read_mixed_kit_order_request','confirm_mixed_kit_order','read_mixed_kit_order_request']);deep(await stock(),positive.chosen.map(()=> '29'));
 const confirmedState=await businessState();calls.length=0;
 const confirmed=await actions.inspectMixedKitRequestAction({},request.mixedKitRequestForm(key));eq(confirmed.document.request.base_intent.state,'submitted');deep(confirmed.document.request.review,positive.canonical);
 eq(confirmed.document.request.confirmation.snapshot.payment_status_at_submission,'pending');eq(confirmed.document.request.confirmation.snapshot.hold_code_at_submission,'payment_review');
 deep(calls,['read_mixed_kit_order_request']);eq(await businessState(),confirmedState);
 calls.length=0;deep((await actions.confirmMixedKitRequestAction({},request.mixedKitRequestForm(key,true))).document,confirmed.document);deep(calls,['read_mixed_kit_order_request']);eq(await businessState(),confirmedState);
 const cancel=randomUUID(),cancelSql=buyer+`select public.cancel_bulk_buyer_order('${confirmed.document.request.confirmation.order_id}','${cancel}');`;
 await adapter.exec(cancelSql);deep(await stock(),positive.chosen.map(()=> '30'));const cancelledState=await businessState();await adapter.exec(cancelSql);eq(await businessState(),cancelledState);
 eq(await scalar(`select count(*) from app_private.mixed_kit_order_intents where account_id='${f.account}' and request_id='${key.request_id}';`),'1');eq(await scalar('select count(*) from public.payment_transactions;'),'0');
 const result={cohort:'increment27_connected_original_transport',assertions:checks,eligible_choices:110,distinct_variants:52,pages:11,public_text_chars:4000,samples,codec_samples:codecSamples,codec_connected:true,positive_transaction_selected_lines:positive.chosen.length,
  exact_original_recovered:true,registration_reserves_nothing:true,confirmation_reserves_once:true,cancellation_releases_once:true,payment_transactions:0,
  boundary:'Connected fresh50-line registration/confirmation and exact original-wire retry over genuine current SQL, with explicit synthetic session/transport. Forged decoded public text cannot register. Native only; no hosted acceptance. SQL unchanged.',application_transport_connected:true,sql_changed:false};
 const folder=resolve('coverage/mixed-kit-minimum');await mkdir(folder,{recursive:true});await writeFile(resolve(folder,'20261025-connected-original-measurement.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({canonical_selected_capacity:result}));return result;
}
