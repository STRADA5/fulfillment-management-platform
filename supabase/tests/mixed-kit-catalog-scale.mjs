import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {catalogJson as q} from './reviewed-catalog-helper.mjs';
import {assertLocalRoot} from './helpers/postgrest-local.mjs';

// Synthetic scale characterization, NOT hosted load, a business maximum/SLO,
// executable real import, or permission to skip canonical product/lot reviews.
export async function runMixedKitCatalogScale({adapter,fixture:f,root}){
 assertLocalRoot(root);let checks=0,family=0;const stages=[];
 const eq=(...a)=>{assert.equal(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 const identity=actor=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const seller=identity(f.seller),buyer=identity(f.buyer);
 const {MixedKitCartDiscoverySchema}=loadProduction('lib/customer-portal/mixed-kit-cart-contracts.ts');
 const {coherentMixedKitCartPages}=loadProduction('lib/customer-portal/mixed-kit-cart-screen-contracts.ts');
 const {prepareMixedKitCartDraft,mixedKitCartReviewForm,parseMixedKitCartReviewForm}=loadProduction('lib/customer-portal/mixed-kit-cart-review-contracts.ts');
 const read=async after=>{const start=performance.now(),value=parse(await adapter.exec(buyer+`select public.read_mixed_kit_cart('${f.account}',${after?`'${after}'`:'null'});`));return{value,ms:performance.now()-start};};
 async function addFamily(){
  const n=family++,draft=parse(await adapter.exec(seller+`select public.create_fulfillment_product_draft('${f.owner}',${q({name:`Synthetic scale family ${n}`,slug:`synthetic-scale-family-${n}`,family_code:`SCALE${n}`,classification:'cosmetic',requires_age_gate:false,packs:[1,6,10,12].map(size=>({units_per_pack:size,price_cents:size*100}))})},gen_random_uuid());`));
  const packs=[];
  for(const pack of draft.variants){
   const terms={tier_2:{unit_price_cents:1100+pack.units_per_pack,minimum_quantity:1,quantity_increment:1,maximum_quantity:25},tier_3:null};
   const snapshot=parse(await adapter.exec(seller+`select public.read_fulfillment_pack_tier_price_review('${f.owner}','${pack.variant_id}');`));
   await adapter.exec(seller+`select public.approve_fulfillment_pack_tier_price('${f.owner}','${pack.variant_id}',${q(snapshot)},${q(terms)},'{"reference":"SYNTHETIC-SCALE-PRICE","notes":"Generated package terms only","identity_checked":true,"prices_checked":true,"package_rules_checked":true}',gen_random_uuid());`);
   packs.push({...pack,terms:terms.tier_2});
  }
  const publication=parse(await adapter.exec(seller+`select public.read_fulfillment_product_publication('${f.owner}','${draft.product_id}');`));
  await adapter.exec(seller+`select public.mark_fulfillment_product_catalog_ready('${f.owner}','${draft.product_id}',${q(publication)},'{"reference":"SYNTHETIC-SCALE-PUBLICATION","notes":"Generated source and independent price review","identity_checked":true,"prices_checked":true,"compliance_checked":true}',gen_random_uuid());`);
  for(const pack of packs.filter(p=>p.units_per_pack!==1))for(let lot=0;lot<2;lot++)await f.syntheticReceive(pack);
 }
 for(const targetFamilies of [0,8,32,48]){
  const started=performance.now();while(family<targetFamilies){await addFamily();if(family%8===0)console.log(`Synthetic scale setup: ${family} new reviewed families, ${family*6} new received/released/catalogued lot choices.`);}
  await f.refreshPolicy();await adapter.exec('analyze public.bulk_buyer_catalog;analyze public.batches;analyze public.product_variants;analyze public.fulfillment_stock_balances;');
  const before=await f.state(),pages=[],times=[];let cursor=null;
  do{const r=await read(cursor);ok(MixedKitCartDiscoverySchema.safeParse(r.value).success);eq(r.value.status,'mixed_cart_context');ok(r.value.catalog.length<=10);pages.push(r.value);times.push(r.ms);cursor=r.value.next_cursor;}while(cursor);
  const scope={account_id:f.account,actor_user_id:f.buyer},items=pages.flatMap(p=>p.catalog),expected=14+family*6;
  eq(items.length,expected);eq(new Set(items.map(it=>it.id)).size,expected);ok(coherentMixedKitCartPages(pages,scope));
  const unique=[...new Map(items.map(it=>[it.variant_id,it])).values()],selection=unique.slice(0,4).map(it=>({catalog_id:it.id,quantity:1})),draft={pages,selection,notes:'SYNTHETIC-SCALE-REVIEW'};
  const prepStart=performance.now(),prepared=prepareMixedKitCartDraft(draft),prepMs=performance.now()-prepStart;eq(prepared.status,'reviewable');
  const form=mixedKitCartReviewForm(draft),payload=form.get('draft'),parseStart=performance.now(),parsed=parseMixedKitCartReviewForm(form),parseMs=performance.now()-parseStart;
  eq(parsed.status,'reviewable');eq(payload.includes('selected_packages_v1'),true);eq(JSON.parse(payload).items.length,4);
  eq(JSON.parse(payload).pages,undefined);eq(JSON.parse(payload).context.catalog,undefined);
  eq(await f.state(),before);eq(await scalar('select count(*) from public.payment_transactions;'),'0');
  const stage={new_families:family,offerings:items.length,distinct_variants:unique.length,pages:pages.length,seed_and_measure_ms:performance.now()-started,
   full_walk_ms:times.reduce((a,b)=>a+b,0),first_page_ms:times[0],max_page_ms:Math.max(...times),
   selected_lines:selection.length,selected_physical_kits:4,prepare_ms:prepMs,parse_ms:parseMs,review_payload_chars:payload.length,review_payload_utf8_bytes:Buffer.byteLength(payload),
   full_loaded_draft_chars:JSON.stringify(draft).length,review_transport_accepted:parsed.status==='reviewable'};
  stages.push(stage);console.log(JSON.stringify({synthetic_catalog_scale_stage:stage}));
 }
 const result={kind:'synthetic_native_selected_review_transport_characterization',verified_at:new Date().toISOString(),assertions:checks,stages,
  fixture:'48 new canonical published four-pack product families; two genuinely received/released/reviewed lots per eligible6/10/12 variant. Single registered/priced for publication but never catalogued/selected.',
  limits:'Same-machine native PostgreSQL17.10, no HTTP/browser/concurrent shoppers or hosted SLO. Real data/workbook untouched. No real import or quantity/price/policy approval.',
  acceptance:stages.every(s=>s.review_transport_accepted)?'all_sampled_review_transports_accepted':'review_transport_scale_gate_failed',
  application_sql_changed:false,application_contracts_changed:true,cohort:'increment19_selected_evidence_transport',baseline_file:'20261024-catalog-scale-optimized-measurement.json',timing_scope:'Incidental data collection only; unchanged SQL performance/EXPLAIN/deep-page controls not rerun or relabeled.'};
 const folder=resolve('coverage/mixed-kit-minimum');await mkdir(folder,{recursive:true});await writeFile(resolve(folder,'20261024-selected-review-transport-measurement.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({synthetic_catalog_scale:result}));return result;
}
