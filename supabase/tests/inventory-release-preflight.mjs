// Actual local PG17 metadata, independently compared with fixture-free PGlite.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {prepareInventoryRelease,compareInventoryRelease} from '../../scripts/inventory-release-plan.mjs';

export async function runInventoryReleasePreflight({query},here){
 const prepared=await prepareInventoryRelease(),sql=readFileSync(join(here,'../preflight-inventory-release.sql'),'utf8');
 const snapshot=async()=>{const results=await query(sql);return(Array.isArray(results)?results:[results]).flatMap(r=>r.rows).find(r=>r.fingerprint)?.fingerprint;};
 const observed=await snapshot(),baseline=compareInventoryRelease(prepared.candidate,observed,{candidate:prepared.candidate,phase:'after'});
 assert.deepEqual(baseline.mismatches,[],'Native and PGlite application schema/ACL metadata must agree.');
 assert.equal(baseline.structural_match,true);assert.equal(baseline.execution_authorized,false);
 assert.deepEqual(baseline.unmanaged,['functions:public.synthetic_framework_helper()']);
 assert.equal(baseline.manual_review_required,true);let checks=5;
 // Verify real catalog changes inside rollback-only transactions. The metadata
 // query's own READ ONLY boundary runs on the same session after those changes.
 // Each probe uses one batch/session, never an intermediate committing call.
 const readBody=sql.replace(/begin read only;/i,'').replace(/set local search_path[^;]*;/i,'').replace(/rollback;/i,'');
 for(const [statement,group,name] of [
  ['alter table public.products disable row level security;','relations','public.products'],
  ['grant select(name) on public.products to anon;','relations','public.products'],
  ['create policy release_probe on public.products for select to anon using(true);','relations','public.products'],
  ['alter table public.products add constraint release_probe check(length(name)>0) not valid;','relations','public.products'],
  ['create index release_probe on public.products(name);','relations','public.products'],
  ["create trigger release_probe before update on public.products for each row execute function app_private.guard_fulfillment_pack_identity();",'relations','public.products'],
  ['grant execute on function public.read_customer_order_confirmation(uuid,uuid) to anon;','functions','public.read_customer_order_confirmation(uuid, uuid)'],
  ['grant usage on schema app_private to anon;','schemas','app_private'],
 ]){
  const results=await query('begin;set local search_path=pg_catalog,public,app_private;'+statement+readBody+'rollback;');
  const changed=(Array.isArray(results)?results:[results]).flatMap(r=>r.rows).find(r=>r.fingerprint)?.fingerprint;
  const result=compareInventoryRelease(prepared.candidate,changed,{candidate:prepared.candidate,phase:'after'});
  assert.equal(result.structural_match,false);assert.ok(result.mismatches.includes(`${group}:${name}`));checks+=2;
 }
 assert.deepEqual(await snapshot(),observed,'Every drift probe rolled back, including grants and policies.');checks++;
 const collision=compareInventoryRelease(prepared.baseline,observed,{candidate:prepared.candidate});
 assert.ok(collision.collisions.length>0);assert.equal(collision.structural_match,false);checks+=2;
 console.log(`inventory-release-preflight: ${checks} actual schema/ACL/no-write/cross-engine assertions passed`);return checks;
}
