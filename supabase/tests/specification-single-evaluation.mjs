// Prototype only. Applied inside the owned adapter's rollback transaction;
// never installed in a running application or any hosted target.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {catalogJson as q} from './reviewed-catalog-helper.mjs';
import {syntheticMixedKitSpecification} from './helpers/mixed-kit-long-specifications.mjs';

const signatures=['app_private.effective_product_specification_fields(uuid,uuid)','app_private.customer_product_specification_fields(uuid,uuid)'];
const last=raw=>Array.isArray(raw)?raw.at(-1):raw;
export const specificationPrototypePriceReview=Object.freeze({reference:'SYNTHETIC-PROTOTYPE-PRICE',notes:'Generated independent package terms for rollback-only specification comparison',identity_checked:true,prices_checked:true,package_rules_checked:true});
const metadataSql=`select jsonb_agg(to_jsonb(p)-'prosrc' order by p.oid) as metadata from pg_proc p where p.oid in(${signatures.map(s=>`'${s}'::regprocedure`).join(',')});`;
export function assertSpecificationPrototypeFlags(env){
 if(env.STRADA_SPECIFICATION_PROTOTYPE_CHECKS!=='1')return;
 assert.equal(env.STRADA_CATALOG_PROFILE_CHECKS,'1');assert.equal(env.STRADA_LONG_SPEC_CHECKS,'1');
}
export function validateSpecificationPrototype(sql){
 assert.equal(typeof sql,'string');const clean=sql.replace(/--[^\n]*/g,'');
 assert.equal((clean.match(/create or replace function /gi)??[]).length,2);
 for(const name of ['effective_product_specification_fields','customer_product_specification_fields'])assert.ok(clean.includes('function app_private.'+name+'('));
 assert.equal((clean.match(/as materialized/gi)??[]).length,2);
 assert.ok(!/\b(begin|commit|rollback|grant|revoke|insert|update|delete|truncate|alter|drop)\b/i.test(clean));
 assert.equal((clean.match(/stable security definer set search_path=''/g)??[]).length,2);return sql;
}
export function compareSpecificationCalls(before,after){
 const name='app_private.current_product_specification(uuid,uuid)',a=before.find(r=>r.signature===name),b=after.find(r=>r.signature===name);
 assert.ok(a&&b&&Number.isSafeInteger(a.calls)&&Number.isSafeInteger(b.calls)&&a.calls>0&&b.calls>0);
 assert.ok(b.calls<a.calls,'Prototype must reduce real current-specification calls, not just change timings.');
 return {baseline_calls:a.calls,prototype_calls:b.calls,reduction_fraction:1-b.calls/a.calls};
}

export async function prepareSpecificationPrototype({adapter,fixture:f}){
 const sql=validateSpecificationPrototype(await readFile(new URL('./fixtures/specification-single-evaluation.sql',import.meta.url),'utf8'));
 let checks=0;const eq=(...a)=>{assert.deepEqual(...a);checks++;};
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),seller=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${f.seller}","role":"authenticated"}';`;
 const cases=[];
 const project=(owner,product,variant)=>`select jsonb_build_object('current',app_private.current_product_specification('${owner}','${product}'),'effective',app_private.effective_product_specification_fields('${owner}','${product}'),'customer',app_private.customer_product_specification_fields('${owner}','${variant}')) as evidence;`;
 const semantic=async(label,product,variant,owner=f.owner)=>{
  const query=project(owner,product,variant),baseline=parse(await adapter.exec(query));
  await adapter.withRolledBackSql('',async tx=>{const before=last(await tx(metadataSql)).rows[0].metadata;await tx(sql);eq(last(await tx(metadataSql)).rows[0].metadata,before);eq(last(await tx(query)).rows[0].evidence,baseline);});
  cases.push({label,current_version:baseline.current.version,customer_visible:!!baseline.customer.customer_specification});return baseline;
 };
 const draft=async(index,source)=>{
  const data={name:'Synthetic prototype '+index,slug:'synthetic-prototype-'+index,family_code:'PROTO'+index,classification:'cosmetic',requires_age_gate:false,packs:[{units_per_pack:1,inventory_only:true},{units_per_pack:6,price_cents:613}],...(source?{specification:source}:{})};
  const created=parse(await adapter.exec(seller+`select public.create_fulfillment_product_draft('${f.owner}',${q(data)},gen_random_uuid());`));
  const pack=created.variants.find(p=>p.units_per_pack===6),review=parse(await adapter.exec(seller+`select public.read_fulfillment_pack_tier_price_review('${f.owner}','${pack.variant_id}');`));
  await adapter.exec(seller+`select public.approve_fulfillment_pack_tier_price('${f.owner}','${pack.variant_id}',${q(review)},${q({tier_2:{unit_price_cents:613,minimum_quantity:1,quantity_increment:1,maximum_quantity:25},tier_3:null})},${q(specificationPrototypePriceReview)},gen_random_uuid());`);
  return {product:created.product_id,variant:pack.variant_id};
 };
 const snapshot=async product=>parse(await adapter.exec(seller+`select public.read_fulfillment_product_publication('${f.owner}','${product}');`));
 const publish=async(item,visibility)=>parse(await adapter.exec(seller+`select public.mark_fulfillment_product_catalog_ready('${f.owner}','${item.product}',${q(await snapshot(item.product))},${q({reference:'SYNTHETIC-PROTOTYPE-PUBLICATION',notes:'Complete synthetic text and visibility reviewed',identity_checked:true,prices_checked:true,compliance_checked:true,specification_checked:true,specification_visibility:visibility})},gen_random_uuid());`));
 const empty=await draft(0,null);eq((await semantic('no-source-unpublished',empty.product,empty.variant)).effective,{});
 const original=syntheticMixedKitSpecification(0),changed=syntheticMixedKitSpecification(1),item=await draft(1,original);
 eq((await semantic('source-unpublished',item.product,item.variant)).customer,{});
 for(const [index,source]of [changed,original,changed].entries()){
  const before=parse(await adapter.exec(seller+`select public.read_fulfillment_draft_specification('${f.owner}','${item.product}');`));
  const saved=parse(await adapter.exec(seller+`select public.correct_fulfillment_draft_specification('${f.owner}','${item.product}',${q(before)},${q(source)},'{"reference":"SYNTHETIC-PROTOTYPE-CORRECTION","reason":"Generated transcription comparison, same physical identity","identity_unchanged":true,"complete_checked":true}',gen_random_uuid());`));
  eq(saved.revision_number,index+1);const state=await semantic('correction-'+(index+1)+(index===1?'-ABA':''),item.product,item.variant);eq(state.current.specification,source);eq(state.effective.specification_revision_id,saved.revision_id);eq(state.customer,{});
 }
 const publication=await publish(item,'customer'),visible=await semantic('corrected-customer-publication',item.product,item.variant);eq(visible.customer.customer_specification,{text:changed.text,publication_event_id:publication.publication_event_id});
 eq((await semantic('foreign-owner',item.product,item.variant,f.otherOwner??'ffffffff-ffff-4fff-8fff-ffffffffffff')).customer,{});
 eq((await semantic('missing-variant',item.product,'ffffffff-ffff-4fff-8fff-ffffffffffff')).customer,{});
 const hidden=await draft(2,original);await publish(hidden,'staff_only');eq((await semantic('staff-only-publication',hidden.product,hidden.variant)).customer,{});
 // Prove direct helper access is still denied with the prototype present.
 await adapter.withRolledBackSql(sql,async tx=>{
  for(const role of ['anon','authenticated','service_role'])for(const signature of signatures){const row=last(await tx(`select has_function_privilege('${role}','${signature}','EXECUTE') as allowed;`)).rows[0];eq(row.allowed,false);}
 });
 console.log(JSON.stringify({specification_prototype_semantics:{assertions:checks,cases}}));
 return {sql,assertions:checks,cases};
}

export async function compareSpecificationPrototypePage({adapter,prototype,identity,readSql,expected,baselineFunctions}){
 let checks=0;const eq=(...a)=>{assert.deepEqual(...a);checks++;};
 const warm=async candidate=>adapter.withRolledBackSql('',async tx=>{
  if(candidate)await tx(prototype.sql);await tx(identity);const values=[];
  for(let n=0;n<3;n++){const start=performance.now(),r=last(await tx(readSql));values.push(performance.now()-start);eq(r.rows[0].page,expected);}return values;
 });
 const baseline=await warm(false),candidate=await warm(true);
 const functions=await adapter.withRolledBackSql("set local track_functions='all';",async tx=>{
  const before=last(await tx(metadataSql)).rows[0].metadata;await tx(prototype.sql);eq(last(await tx(metadataSql)).rows[0].metadata,before);
  eq(last(await tx(identity+readSql)).rows[0].page,expected);
  return last(await tx(`reset role;set local search_path='';select jsonb_agg(jsonb_build_object('signature',funcid::regprocedure::text,'calls',calls,'total_ms',total_time,'self_ms',self_time) order by self_time desc) as functions from pg_catalog.pg_stat_xact_user_functions where calls>0;`)).rows[0].functions;
 });
 const reduction=compareSpecificationCalls(baselineFunctions,functions);checks++;
 for(const signature of ['public.read_bulk_buyer_portal(text,uuid)','app_private.lock_buyer_mixed_kit_account_context(uuid,jsonb)']){eq(functions.find(r=>r.signature===signature).calls,baselineFunctions.find(r=>r.signature===signature).calls);}
 const median=values=>values.slice().sort((a,b)=>a-b)[1];
 return {assertions:checks,baseline_warm_ms:baseline,prototype_warm_ms:candidate,baseline_median_ms:median(baseline),prototype_median_ms:median(candidate),functions,...reduction,exact_page:true,metadata_unchanged:true,rolled_back:true};
}
