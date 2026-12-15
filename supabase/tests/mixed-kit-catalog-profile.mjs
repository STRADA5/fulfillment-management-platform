// Diagnostic only: canonical synthetic catalog, native loopback and local
// transaction-scoped instrumentation. No application/schema/index rewrite.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {assertLocalRoot} from './helpers/postgrest-local.mjs';
import {seedSelectedCapacityCatalog} from './mixed-kit-selected-capacity.mjs';
import {prepareSpecificationPrototype,compareSpecificationPrototypePage} from './specification-single-evaluation.mjs';

export function assertCatalogProfileFlags(env){
 if(env.STRADA_CATALOG_PROFILE_CHECKS!=='1')return;
 assert.equal(env.STRADA_LONG_SPEC_CHECKS,'1','Catalog profiling requires canonical long specifications.');
 for(const flag of ['STRADA_SELECTED_CAPACITY_CHECKS','STRADA_CATALOG_SCALE_CHECKS','STRADA_LARGE_BROWSER_CHECKS','STRADA_SELECTED_BROWSER_CHECKS','STRADA_ORIGINAL_BROWSER_CHECKS','STRADA_POSTGREST_CHECKS','STRADA_POSTGREST_BROWSER'])assert.notEqual(env[flag],'1','Catalog profiling must not alter another fixed native/HTTP/browser cohort.');
}
export function catalogProfilePositions(length){
 assert.ok(Number.isInteger(length)&&length>0);
 return [...new Set([0,Math.floor(length/2),length-1])];
}
export async function prepareCatalogProfileFixture({read,refresh,commerce}){
 // The preceding policy-action fixture deliberately ends withdrawn. Verify
 // refusal first, then use its genuine reviewed-policy setup, never a bypass.
 const before=await commerce();assert.equal((await read()).status,'policy_unavailable');
 await refresh();assert.deepEqual(await commerce(),before);
 assert.equal((await read()).status,'mixed_cart_context');
}
export function summarizeCatalogFunctionProfile(rows){
 assert.ok(Array.isArray(rows)&&rows.length>0);
 const names=new Set();
 for(const r of rows){
  assert.ok(typeof r.signature==='string'&&!names.has(r.signature));names.add(r.signature);
  assert.ok(Number.isSafeInteger(r.calls)&&r.calls>0);
  for(const k of ['total_ms','self_ms'])assert.ok(Number.isFinite(r[k])&&r[k]>=0);
  assert.ok(r.self_ms<=r.total_ms+0.001);
 }
 const total=rows.find(r=>r.signature==='app_private.read_mixed_kit_cart_discovery(uuid,uuid)');assert.ok(total&&total.calls===1&&total.total_ms>0);
 return {discovery_ms:total.total_ms,top_self:rows.slice().sort((a,b)=>b.self_ms-a.self_ms||a.signature.localeCompare(b.signature)).slice(0,12),
  portal:rows.find(r=>r.signature==='public.read_bulk_buyer_portal(text,uuid)'),locks:rows.find(r=>r.signature==='app_private.lock_buyer_mixed_kit_account_context(uuid,jsonb)')};
}

export async function runMixedKitCatalogProfile({adapter,fixture:f,root,prototype=false}){
 assertLocalRoot(root);assert.ok(f.longSpecifications);let checks=0;const stages=[];
 const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{')||l.startsWith('['))),result=raw=>Array.isArray(raw)?raw.at(-1):raw;
 const identity=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${f.buyer}","role":"authenticated"}';`;
 const readSql=after=>`select public.read_mixed_kit_cart('${f.account}',${after?`'${after}'`:'null'}) as page;`;
 const {MixedKitCartDiscoverySchema}=loadProduction('lib/customer-portal/mixed-kit-cart-contracts.ts');
 const {coherentMixedKitCartPages}=loadProduction('lib/customer-portal/mixed-kit-cart-screen-contracts.ts');
 // Complete-row hashes cover all public/private business tables, including
 // immutable audit. Privileged observation never supplies application results.
 const tables=parse(await adapter.exec(`select coalesce(jsonb_agg(jsonb_build_array(n.nspname,c.relname) order by n.nspname,c.relname),'[]') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in('public','app_private') and c.relkind in('r','p');`));
 const ident=name=>{assert.match(name,/^[a-z_][a-z0-9_]*$/);return '"'+name+'"';};
 const hashes=tables.map(([s,n])=>`'${s}.${n}',(select md5(coalesce(string_agg(to_jsonb(t)::text,'' order by to_jsonb(t)::text),'')) from ${ident(s)}.${ident(n)} t)`);
 const stateSql='select '+Array.from({length:Math.ceil(hashes.length/40)},(_,n)=>'jsonb_build_object('+hashes.slice(n*40,n*40+40).join(',')+')').join('||')+';';
 const state=async()=>parse(await adapter.exec(stateSql));
 const definitionSql=`select md5(coalesce(string_agg(pg_get_functiondef(p.oid),'' order by p.oid::regprocedure::text),'')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in('public','app_private','app_mixed_kit_api') and p.prokind in('f','p');`;
 const definitions=(await adapter.exec(definitionSql)).trim();
 await prepareCatalogProfileFixture({read:async()=>parse(await adapter.exec(identity+readSql(null))),refresh:f.refreshPolicy,commerce:f.readPolicyBusinessState});
 const experiment=prototype?await prepareSpecificationPrototype({adapter,fixture:f}):null;
 if(experiment)checks+=experiment.assertions;
 let setupAssertions=0;
 for(const size of [14,110]){
  if(size===110){const setup=await seedSelectedCapacityCatalog({adapter,fixture:f,root});setupAssertions=setup.assertions;}
  const before=await state(),pages=[],walkTimes=[];let after=null;
  do{const start=performance.now(),page=parse(await adapter.exec(identity+readSql(after)));walkTimes.push(performance.now()-start);ok(MixedKitCartDiscoverySchema.safeParse(page).success);eq(page.status,'mixed_cart_context');pages.push(page);after=page.next_cursor;}while(after);
  const items=pages.flatMap(p=>p.catalog);eq(items.length,size);eq(new Set(items.map(it=>it.id)).size,size);ok(coherentMixedKitCartPages(pages,{account_id:f.account,actor_user_id:f.buyer}));
  for(const it of items){deep(it.customer_specification,f.longSpecifications[it.variant_id]);eq(it.customer_specification.text.length,4000);}
  const samples=[];
  for(const index of catalogProfilePositions(pages.length)){
   const expected=pages[index],timings=[];
   // Warm, uninstrumented repetitions use fresh native connections, exactly
   // the same authenticated reader and unchanged database settings.
   for(let n=0;n<3;n++){const start=performance.now(),page=parse(await adapter.exec(identity+readSql(expected.after)));timings.push(performance.now()-start);deep(page,expected);}
   const measured=await adapter.withRolledBackSql("set local track_functions='all';",async tx=>{
    const raw=await tx(identity+readSql(expected.after));deep(result(raw).rows[0].page,expected);
    const stats=await tx(`reset role;set local search_path='';select coalesce(jsonb_agg(jsonb_build_object('signature',funcid::regprocedure::text,'calls',calls,'total_ms',total_time,'self_ms',self_time) order by self_time desc,funcid),'[]') as functions from pg_catalog.pg_stat_xact_user_functions where calls>0;`);
    return result(stats).rows[0].functions;
   });
   const summary=summarizeCatalogFunctionProfile(measured);eq(Number(summary.portal?.calls),2);eq(Number(summary.locks?.calls),expected.catalog.length);
   eq(measured.some(r=>r.signature==='app_private.read_buyer_mixed_kit_account_context(uuid,jsonb)'),false);
   // EXPLAIN ANALYZE really executes a read under authenticated authority and
   // rolls it back. A top-level Result cannot reveal nested SQL plans; retain
   // that limitation instead of inventing an index recommendation.
   const explain=await adapter.withRolledBackSql(identity,async tx=>result(await tx('explain (analyze,buffers,format json) '+readSql(expected.after))).rows[0]['QUERY PLAN']);
   ok(explain[0]['Execution Time']>0);eq(explain[0].Plan['Actual Rows'],1);
   const comparison=experiment?await compareSpecificationPrototypePage({adapter,prototype:experiment,identity,readSql:readSql(expected.after),expected,baselineFunctions:measured}):null;
   if(comparison)checks+=comparison.assertions;
   samples.push({page:index+1,returned_choices:expected.catalog.length,after:expected.after,warm_ms:timings,warm_median_ms:timings.slice().sort((a,b)=>a-b)[1],function_profile:summary,all_functions:measured,explain,...(comparison?{prototype:comparison}:{})});
   if(comparison)console.log(JSON.stringify({specification_prototype_page:{choices:size,page:index+1,baseline_ms:comparison.baseline_median_ms,prototype_ms:comparison.prototype_median_ms,calls:[comparison.baseline_calls,comparison.prototype_calls]}}));
   console.log(JSON.stringify({catalog_profile_page:{choices:size,page:index+1,warm_median_ms:samples.at(-1).warm_median_ms,discovery_ms:summary.discovery_ms,top_self:summary.top_self.slice(0,3)}}));
  }
  deep(await state(),before);eq((await adapter.exec(definitionSql)).trim(),definitions);
  stages.push({choices:size,pages:pages.length,public_text_chars:4000,walk_ms:walkTimes.reduce((a,b)=>a+b,0),walk_pages_ms:walkTimes,samples,all_business_table_hashes_unchanged:true,business_tables:tables.length,definitions_unchanged:true});
 }
 const output={cohort:prototype?'increment29_rollback_specification_single_evaluation':'increment28_canonical_catalog_function_profile',verified_at:new Date().toISOString(),assertions:checks,setup_assertions:setupAssertions,stages,...(experiment?{prototype_semantics:experiment.cases,prototype_rollback_only:true}:{}),
  boundary:prototype?'Rollback-only two-helper specification prototype in fresh disposable PostgreSQL17.10. Exact semantic/page comparison and transaction-local counters; function owner/ACL/mode/attributes checked unchanged within the transaction, definitions restored by rollback, all business rows unchanged during measurement. Setup uses genuine synthetic draft/correction/publication/policy/price review operations. Not installed, promoted or used by compiled HTTP/browser checkout. No global settings/stats reset, index, persistent schema/app/hosted/private-data change, GoTrue/physical/paid or performance SLO acceptance. Same-backend warm pairs exclude DDL/connection setup from timed SELECTs; cache/order/machine variance remains.':
   'Fresh disposable native PostgreSQL17.10. Previous fixture withdrawal is verified, then its genuine reviewed-policy refresh prepares the sample without commerce changes. Transaction-local track_functions with same authenticated reader and complete page comparison; privileged statistics/state observation only. No global settings/stats reset, function replacement, index/schema/app/hosted/private-data changes. No HTTP/browser/GoTrue/physical/paid or performance SLO acceptance. EXPLAIN exposes top-level execution only, not nested query plans. Timings have instrumentation/connection/cache/machine variance and are not summed across nested calls.'};
 const folder=resolve('coverage/mixed-kit-minimum');await mkdir(folder,{recursive:true});await writeFile(resolve(folder,prototype?'20261025-specification-prototype-measurement.json':'20261025-catalog-profile-measurement.json'),JSON.stringify(output,null,2)+'\n');
 console.log(JSON.stringify({canonical_catalog_profile:output}));return output;
}
