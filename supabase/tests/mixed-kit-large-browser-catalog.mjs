import assert from 'node:assert/strict';
import {catalogJson as q} from './reviewed-catalog-helper.mjs';
import {assertLocalRoot} from './helpers/postgrest-local.mjs';
import {syntheticMixedKitSpecification} from './helpers/mixed-kit-long-specifications.mjs';
import {loadProduction} from '../../tests/helpers/load-production.mjs';

// Fixed sampled corpus, not an application/business maximum or real import.
export function assertLargeBrowserCohortFlags(env){
 if(env.STRADA_LARGE_BROWSER_CHECKS!=='1')return;
 assert.ok(env.STRADA_LONG_SPEC_CHECKS==='1'&&env.STRADA_POSTGREST_CHECKS==='1'&&env.STRADA_POSTGREST_BROWSER==='1'&&env.STRADA_CATALOG_SCALE_CHECKS!=='1','Large-browser acceptance requires the isolated long-spec HTTP/browser cohort, never the historical scale corpus.');
}
export function largeBrowserFamily(index){
 assert.ok(Number.isInteger(index)&&index>=0&&index<8);
 return {name:`Synthetic browser family ${index}`,slug:`synthetic-browser-family-${index}`,family_code:`BROWSER${index}`,classification:'cosmetic',requires_age_gate:false,
  packs:[1,6,10,12].map(size=>({units_per_pack:size,price_cents:size*100})),
  specification:{...syntheticMixedKitSpecification(index%3),source_reference:`SYNTHETIC-STAFF-ONLY-SOURCE-LARGE-${index}`}};
}
export function selectLargeBrowserKits(items){
 const chosen=[],add=it=>{if(it&&!chosen.some(v=>v.variant_id===it.variant_id))chosen.push(it);};
 add(items.at(-1));for(const it of items){add(it);if(chosen.length===2)break;}
 for(const size of [6,10,12])if(!chosen.some(it=>it.units_per_pack===size))add(items.find(it=>it.units_per_pack===size));
 for(const it of items){if(chosen.length===4)break;add(it);}
 assert.equal(chosen.length,4);assert.equal(new Set(chosen.map(it=>it.variant_id)).size,4);
 assert.deepEqual([...new Set(chosen.map(it=>it.units_per_pack))].sort((a,b)=>a-b),[6,10,12]);
 return chosen;
}
export async function seedLargeBrowserCatalog({adapter,fixture:f,root}){
 assertLocalRoot(root);assert.ok(f.longSpecifications);let checks=0;
 const eq=(...v)=>{assert.equal(...v);checks++;},deep=(...v)=>{assert.deepEqual(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;};
 const identity=actor=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const seller=identity(f.seller),buyer=identity(f.buyer),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{')));
 const unrelated=async()=>(await adapter.exec(`select md5(jsonb_build_array(
  (select jsonb_agg(to_jsonb(x) order by id) from public.orders x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.order_inventory_reservations x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.payment_transactions x),
  (select jsonb_agg(to_jsonb(x) order by account_id,request_id) from app_private.customer_order_intents x))::text);`)).trim();
 const before=await unrelated();
 for(let n=0;n<8;n++){
  const source=largeBrowserFamily(n),draft=parse(await adapter.exec(seller+`select public.create_fulfillment_product_draft('${f.owner}',${q(source)},gen_random_uuid());`));eq(draft.variants.length,4);
  const packs=[];for(const pack of draft.variants){
   const terms={tier_2:{unit_price_cents:1100+n*10+pack.units_per_pack,minimum_quantity:1,quantity_increment:1,maximum_quantity:25},tier_3:null};
   const snapshot=parse(await adapter.exec(seller+`select public.read_fulfillment_pack_tier_price_review('${f.owner}','${pack.variant_id}');`));
   await adapter.exec(seller+`select public.approve_fulfillment_pack_tier_price('${f.owner}','${pack.variant_id}',${q(snapshot)},${q(terms)},'{"reference":"SYNTHETIC-BROWSER-PRICE","notes":"Generated independent package terms","identity_checked":true,"prices_checked":true,"package_rules_checked":true}',gen_random_uuid());`);
   packs.push({...pack,terms:terms.tier_2});
  }
  const publication=parse(await adapter.exec(seller+`select public.read_fulfillment_product_publication('${f.owner}','${draft.product_id}');`));deep(publication.specification,source.specification);
  const published=parse(await adapter.exec(seller+`select public.mark_fulfillment_product_catalog_ready('${f.owner}','${draft.product_id}',${q(publication)},'{"reference":"SYNTHETIC-BROWSER-PUBLICATION","notes":"Complete generated source and independent price review","identity_checked":true,"prices_checked":true,"compliance_checked":true,"specification_checked":true,"specification_visibility":"customer"}',gen_random_uuid());`));eq(published.specification_visibility,'customer');
  for(const pack of packs){f.longSpecifications[pack.variant_id]={text:source.specification.text,publication_event_id:published.publication_event_id};if(pack.units_per_pack!==1)for(let lot=0;lot<2;lot++)await f.syntheticReceive(pack);}
 }
 await f.refreshPolicy();
 const {MixedKitCartDiscoverySchema}=loadProduction('lib/customer-portal/mixed-kit-cart-contracts.ts');
 const pages=[];let after=null;do{const page=parse(await adapter.exec(buyer+`select public.read_mixed_kit_cart('${f.account}',${after?`'${after}'`:'null'});`));ok(MixedKitCartDiscoverySchema.safeParse(page).success);pages.push(page);after=page.next_cursor;}while(after);
 const items=pages.flatMap(p=>p.catalog);eq(items.length,62);eq(new Set(items.map(it=>it.id)).size,62);eq(new Set(items.map(it=>it.variant_id)).size,28);eq(pages.length,7);
 for(const it of items){deep(it.customer_specification,f.longSpecifications[it.variant_id]);eq(it.quantity_available,30);}
 eq(await unrelated(),before);
 const result={assertions:checks,new_families:8,eligible_choices:62,distinct_variants:28,pages:7,public_text_chars:4000,orders_reservations_intents_payments_unchanged:true};
 f.largeBrowserCatalog=result;console.log(JSON.stringify({large_browser_catalog_setup:result}));return result;
}
