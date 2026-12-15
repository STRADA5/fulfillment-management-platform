import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
// Only the runner-owned disposable loopback clone, never a supplied URL.
export async function runProductSpecificationContracts(adapter,here){
 await adapter.exec(readFileSync(join(here,'product-pack-identity.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const actor='dc100000-0000-4000-8000-000000000001',tenant='dc200000-0000-4000-8000-000000000001';
 await adapter.exec(`update public.fulfillment_client_entitlements set status='active' where client_tenant_id='${tenant}';`);
 const identity=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`,quote=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`;
 const parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 const spec={text:'Fictional complete formulation with all components. '.repeat(7)+'\nFinal component and package retained.',source_reference:'Fictional source row 7'};
 let checks=0;const eq=(...args)=>{assert.equal(...args);checks++;},deep=(...args)=>{assert.deepEqual(...args);checks++;};
 const form=new FormData();for(const[k,v]of Object.entries({tenantId:tenant,requestId:randomUUID(),name:'Fictional exact source',familyCode:'ACTION-SPEC',classification:'cosmetic',ageGate:'not-required',complianceSummary:'Separate fictional restriction notes',specificationText:spec.text,specificationReference:spec.source_reference}))form.set(k,v);
 form.append('packSize','1');form.set('saleMode_1','inventory');
 let dropSource=true,calls=0,invalidations=0;
 const {createProductDraftAction}=loadProduction('app/(fulfillment)/fulfillment/products/actions.ts',{'@/lib/fulfillment-operations/data':{getFulfillmentSession:async()=>({user:{id:actor},client:{rpc:async(name,args)=>{
  eq(name,'create_fulfillment_product_draft');calls++;const result=parse(await adapter.exec(`${identity}select public.create_fulfillment_product_draft('${args.p_tenant}',${quote(args.p_data)},'${args.p_request}');`));
  if(dropSource)delete result.specification;return{data:result};
 }}})},'next/cache':{revalidatePath(){invalidations++;}}});
 const unknown=await createProductDraftAction({},form);eq(unknown.uncertain,true);eq(unknown.saved,undefined);eq(invalidations,0);
 const afterUnknown=await scalar(`select count(*) from app_private.fulfillment_product_specifications where request_id='${form.get('requestId')}';`);eq(afterUnknown,'1');
 dropSource=false;const saved=await createProductDraftAction({},form);deep(saved.saved.specification,spec);eq(saved.saved.replayed,true);eq(invalidations,1);eq(calls,2);
 eq(await scalar(`select count(*) from app_private.fulfillment_product_events where request_id='${form.get('requestId')}';`),'1');
 const data=(family)=>({name:'Fictional lock product',slug:family.toLowerCase(),family_code:family,classification:'cosmetic',requires_age_gate:false,packs:[{units_per_pack:6,price_cents:613}],specification:spec});
 const create=(family,key)=>`${identity}select public.create_fulfillment_product_draft('${tenant}',${quote(data(family))},'${key}');`;
 const blocked=async marker=>{for(let n=0;n<180;n++){if(await scalar(`select exists(select 1 from pg_stat_activity where pid<>pg_backend_pid() and query like '%${marker}%' and wait_event_type='Lock' and cardinality(pg_blocking_pids(pid))>0);`)==='true'){checks++;return;}await delay(20);}assert.fail('contender was not observed blocked at '+marker);};
 // Revoke only after a real contender is blocked. Release no lock based on a
 // fixed sleep, and require no product/specification/receipt after the denial.
 for(const kind of ['request','family']){
  const family=`WAIT-SPEC-${kind.toUpperCase()}`,key=randomUUID(),marker=`spec_${kind}_${key.replaceAll('-','')}`;
  const lockKey=kind==='request'?`${actor}:${key}`:`${tenant}:product-family:${family}`;
  await adapter.withCommittedSql(`select pg_advisory_xact_lock(hashtextextended('${lockKey}',0));`,async()=>{
   const contender=adapter.spawnSql(`/*${marker}*/${create(family,key)}`);
   await blocked(marker);
   await adapter.exec(`update public.fulfillment_client_entitlements set status='suspended' where client_tenant_id='${tenant}';`);
   // The lock owner commits after the callback. Keep the contender handle.
   return contender;
  }).then(async contender=>{const result=await contender.done;eq(result.status,1,result.stdout);assert.match(result.stderr,/fulfillment_client_catalog_required/);checks++;});
  eq(await scalar(`select count(*) from app_private.fulfillment_product_families where family_code='${family}';`),'0');
  eq(await scalar(`select count(*) from app_private.fulfillment_product_specifications where request_id='${key}';`),'0');
  eq(await scalar(`select count(*) from public.fulfillment_access_request_receipts where request_id='${key}';`),'0');
  await adapter.exec(`update public.fulfillment_client_entitlements set status='active' where client_tenant_id='${tenant}';`);
 }
 eq(await scalar(`select count(*) from public.batches;`),'0');eq(await scalar(`select count(*) from public.fulfillment_stock_ledger;`),'0');
 console.log(`Product specifications: ${checks} actual-action, immutable replay, post-lock revocation and no-stock assertions passed.`);return checks;
}
