import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {catalogJson as q} from './reviewed-catalog-helper.mjs';
export async function runMixedKitStaffWriteContracts(adapter,here,f,{onFixture}={}){
 const {owner,account,otherAccount,seller,buyer,outsider,store,state}=f;
 const c=loadProduction('lib/customer-portal/mixed-kit-staff-contracts.ts'),w=loadProduction('lib/customer-portal/mixed-kit-staff-write-contracts.ts');
 const parse=out=>JSON.parse(out.split('\n').find(v=>v.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();let checks=0;
 const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const claims=(actor=seller)=>`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const identity=(actor=seller)=>`set role authenticated;${claims(actor)}`;
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 const context=async()=>parse(await adapter.exec(identity()+`select public.read_fulfillment_mixed_kit_policy_context('${owner}','${account}');`)).context;
 const review={reference:'SYNTHETIC-STAFF-WRITER',account_source_checked:true,quantity_rule_checked:true,independent_price_terms_required:true};
 const reviewSql=(ctx,key,value=review,which=account)=>`select public.review_fulfillment_mixed_kit_policy('${owner}','${which}',${q(ctx)},${q(value)},'${key}');`;
 const revokeSql=(policy,key,reference='SYNTHETIC-WITHDRAWAL')=>`select public.revoke_fulfillment_mixed_kit_policy('${owner}','${account}','${policy}','${reference}','${key}');`;
 const lookupSql=key=>`select public.read_fulfillment_mixed_kit_policy_request('${owner}','${account}','${key}');`;
 const lookup=async key=>{const v=parse(await adapter.exec(identity()+lookupSql(key)));ok(c.MixedKitStaffRequestReadSchema.safeParse(v).success);return v;};
 const counts=()=>scalar(`select jsonb_build_array((select count(*) from app_private.mixed_kit_policy_events),(select count(*) from public.bulk_buyer_audit),(select count(*) from public.fulfillment_access_request_receipts))::text;`);
 const business=()=>scalar(`select md5(jsonb_build_array(
  (select jsonb_agg(to_jsonb(x) order by id) from public.batches x),(select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_balances x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_ledger x),(select jsonb_agg(to_jsonb(x) order by id) from public.orders x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.order_inventory_reservations x),(select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_catalog x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_accounts x),(select jsonb_agg(to_jsonb(x) order by account_id,user_id) from public.bulk_buyer_members x),
  (select jsonb_agg(to_jsonb(x) order by tenant_id,user_id) from public.tenant_members x),(select jsonb_agg(to_jsonb(x) order by tenant_id) from app_private.organization_pricing_settings x),
  (select jsonb_agg(to_jsonb(x) order by kind,subject_key) from app_private.buyer_setup_context_versions x),(select count(*) from public.payment_transactions))::text);`);
 const noChange=await state(),businessBefore=await business();
 const oldDefinition=await scalar(`select md5(pg_get_functiondef('app_private.check_mixed_kit_policy_event()'::regprocedure));`);
 await adapter.exec(readFileSync(join(here,'../proposed-mixed-kit-staff-writes.sql'),'utf8'));eq(await state(),noChange);
 const ctx=await context(),key=randomUUID(),save=reviewSql(ctx,key);
 const beforeCounts=JSON.parse(await counts());
 const saved=parse(await adapter.exec(identity()+save));eq(saved.replayed,false);eq(saved.order_ready,false);eq(saved.actor_user_id,seller);
 const proof=await lookup(key),input={owner_tenant_id:owner,account_id:account,actor_user_id:seller,request_id:key,decision:'reviewed',context:ctx,review};
 ok(w.matchesMixedKitStaffWrite(proof,input));eq(proof.event.id,saved.policy_event_id);deep(JSON.parse(await counts()),beforeCounts.map(n=>n+1));eq(await business(),businessBefore);
 const once=await state(),onceCounts=await counts();
 const replay=parse(await adapter.exec(identity()+save));eq(replay.replayed,true);deep({...replay,replayed:false},saved);eq(await state(),once);eq(await counts(),onceCounts);
 for(const [sql,pattern] of [[reviewSql(ctx,key,{...review,reference:'OTHER'}),/23505: fulfillment_request_conflict/],[revokeSql(saved.policy_event_id,key),/23505: fulfillment_request_conflict/],
  [reviewSql(ctx,randomUUID()),/40001/],[reviewSql(ctx,randomUUID(),{...review,quantity_rule_checked:false}),/22023/],[reviewSql(ctx,randomUUID(),review,otherAccount),/40001|42501|23514/]]){
  await deny(identity()+sql,pattern);eq(await state(),once);eq(await counts(),onceCounts);
 }
 for(const role of ['anon','service_role'])for(const sql of [save,revokeSql(saved.policy_event_id,randomUUID())]){await deny(`set role ${role};${claims()}${sql}`,/42501/);eq(await state(),once);}
 for(const actor of [buyer,outsider,'cb100000-0000-4000-8000-000000000004'])for(const sql of [save,revokeSql(saved.policy_event_id,randomUUID())]){await deny(identity(actor)+sql,/42501/);eq(await state(),once);}
 await deny(`set role authenticated;set request.jwt.claims='{}';${save}`,/42501/);eq(await state(),once);
 for(const sql of [save,revokeSql(saved.policy_event_id,randomUUID())]){
  await adapter.withRolledBackSql(`update public.tenant_members set status='disabled' where tenant_id='${owner}' and user_id='${seller}';`,async tx=>{await assert.rejects(tx(identity()+sql),e=>e.code==='42501');checks++;});eq(await state(),once);
 }
 for(const hold of [`select id from public.bulk_buyer_accounts where id='${account}' for update`,`select id from public.tenant_members where tenant_id='${owner}' and user_id='${seller}' for update`]){
  await adapter.withHeldSql(hold,()=>deny(identity()+save,/40001/));eq(await state(),once);
 }
 await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${seller}:${key}',0));`,()=>deny(identity()+save,/40001/));eq(await state(),once);
 // Flush the genuine unchanged constraint, including previously queued bad
 // evidence in the same test transaction; never disable/replace its guard.
 const badId=randomUUID(),badKey=randomUUID(),badAudit=randomUUID();
 const bad=`insert into public.bulk_buyer_audit(id,tenant_id,actor_id,action,subject_id,created_at) values('${badAudit}','${owner}','${seller}','mixed_kit_policy_reviewed','${badId}',clock_timestamp());
 insert into app_private.mixed_kit_policy_events(id,owner_tenant_id,account_id,source_location_id,policy_version,previous_policy_id,decision,actor_user_id,request_id,audit_id,binding,review,result,created_at)
 select '${badId}',owner_tenant_id,account_id,source_location_id,policy_version+1,id,'reviewed',actor_user_id,'${badKey}','${badAudit}',binding,review,result,clock_timestamp() from app_private.mixed_kit_policy_events where id='${saved.policy_event_id}';`;
 await adapter.withRolledBackSql(bad,async tx=>{await assert.rejects(tx(identity()+revokeSql(badId,randomUUID())),e=>e.code==='23514');checks++;});eq(await state(),once);eq(await counts(),onceCounts);
 // Held source prevents fresh review, but not historical same-key replay or
 // deliberate current-head revocation. All changes below roll back together.
 await adapter.withRolledBackSql(`update public.fulfillment_locations set status='held' where id='${store}';`,async tx=>{
  const r=await tx(identity()+save);eq((Array.isArray(r)?r.at(-1):r).rows[0].review_fulfillment_mixed_kit_policy.replayed,true);
  const r2=await tx(identity()+revokeSql(saved.policy_event_id,randomUUID()));eq((Array.isArray(r2)?r2.at(-1):r2).rows[0].revoke_fulfillment_mixed_kit_policy.status,'mixed_kit_policy_revocation_saved');
 });eq(await state(),once);eq(await counts(),onceCounts);
 const revokeKey=randomUUID(),revoked=parse(await adapter.exec(identity()+revokeSql(saved.policy_event_id,revokeKey)));eq(revoked.replayed,false);eq(revoked.order_ready,false);
 const withdrawn=await lookup(revokeKey);ok(w.matchesMixedKitStaffWrite(withdrawn,{owner_tenant_id:owner,account_id:account,actor_user_id:seller,request_id:revokeKey,decision:'revoked',expected_policy_id:saved.policy_event_id,reference:'SYNTHETIC-WITHDRAWAL'}));
 const withdrawnState=await state();eq(parse(await adapter.exec(identity()+save)).replayed,true);eq(await state(),withdrawnState);eq((await lookup(key)).event.decision,'reviewed');
 eq(parse(await adapter.exec(identity()+revokeSql(saved.policy_event_id,revokeKey))).replayed,true);eq(await state(),withdrawnState);
 await deny(identity()+revokeSql(saved.policy_event_id,randomUUID()),/40001/);eq(await state(),withdrawnState);
 // Concurrent original review requests may refuse NOWAIT. Retry uses only the
 // same frozen context/key and creates exactly one event/audit/receipt.
 const raceCtx=await context(),raceKey=randomUUID(),race=reviewSql(raceCtx,raceKey),raceBefore=JSON.parse(await counts());
 const raced=await Promise.all([adapter.spawnSql(identity()+race).done,adapter.spawnSql(identity()+race).done]);ok(raced.some(r=>r.status===0));for(const r of raced)if(r.status!==0){assert.match(r.stderr,/40001/);checks++;}
 eq(parse(await adapter.exec(identity()+race)).replayed,true);deep(JSON.parse(await counts()),raceBefore.map(n=>n+1));eq((await lookup(raceKey)).event.request_id,raceKey);
 // Production DAL dispatch/independent-proof path over genuine authenticated
 // SQL, including committed writes whose transport response disappears.
 const calls=[];let lose=false,readUnavailable=false,currentActor=seller;
 const api=loadProduction('lib/customer-portal/mixed-kit-staff-writes.ts',{
  './access-approval':{getCustomerApprovalSession:async()=>({user:{id:currentActor},client:{rpc:async(name,a)=>{
   calls.push(name);const sql=name==='review_fulfillment_mixed_kit_policy'?reviewSql(a.p_context,a.p_request,a.p_review):name==='revoke_fulfillment_mixed_kit_policy'?revokeSql(a.p_expected_policy,a.p_request,a.p_reference):null;assert.ok(sql);
   const data=parse(await adapter.exec(identity()+sql));if(lose)throw Error('SYNTHETIC_LOST_AFTER_COMMIT');return{data,error:null};
  }}})},
  './mixed-kit-staff':{readMixedKitStaffRequest:async s=>{calls.push('read');assert.equal(s.actor_user_id,currentActor);if(readUnavailable)throw Error('SYNTHETIC_PROOF_UNAVAILABLE');return lookup(s.request_id);}}
 });
 const dalInput={...input,context:await context(),request_id:randomUUID()};lose=true;
 eq((await api.saveMixedKitStaffPolicy(dalInput)).status,'verified');deep(calls,['review_fulfillment_mixed_kit_policy','read']);
 calls.length=0;const dalNext={...dalInput,context:await context(),request_id:randomUUID()};readUnavailable=true;eq((await api.saveMixedKitStaffPolicy(dalNext)).status,'uncertain');const uncertainState=await state();
 readUnavailable=false;calls.length=0;eq((await api.recoverMixedKitStaffPolicy(dalNext)).status,'verified');deep(calls,['read']);eq(await state(),uncertainState);
 calls.length=0;currentActor=outsider;eq((await api.saveMixedKitStaffPolicy(dalNext)).status,'not_sent');eq(calls.length,0);currentActor=seller;
 const defs=[['app_mixed_kit_staff_api.review_policy(uuid,uuid,jsonb,jsonb,uuid)',true],['app_mixed_kit_staff_api.revoke_policy(uuid,uuid,uuid,text,uuid)',true],['public.review_fulfillment_mixed_kit_policy(uuid,uuid,jsonb,jsonb,uuid)',false],['public.revoke_fulfillment_mixed_kit_policy(uuid,uuid,uuid,text,uuid)',false]];
 for(const[signature,definer]of defs){const flags=parse(await adapter.exec(`select jsonb_build_object('definer',prosecdef,'config',proconfig) from pg_proc where oid='${signature}'::regprocedure;`));eq(flags.definer,definer);deep(flags.config,['search_path=""']);for(const role of ['anon','authenticated','service_role'])eq(await scalar(`select has_function_privilege('${role}','${signature}','EXECUTE');`),String(role==='authenticated'));}
 eq(await scalar(`select has_schema_privilege('authenticated','app_private','USAGE');`),'false');eq(await scalar(`select has_function_privilege('authenticated','app_private.confirm_mixed_kit_policy_review(uuid,uuid,jsonb,jsonb,uuid)','EXECUTE');`),'false');
 eq(await scalar(`select md5(pg_get_functiondef('app_private.check_mixed_kit_policy_event()'::regprocedure));`),oldDefinition);
 eq(await scalar(`select prosecdef from pg_proc where oid='app_private.check_mixed_kit_policy_event()'::regprocedure;`),'false');
 eq(await scalar(`select tgdeferrable and tginitdeferred from pg_trigger where tgname='mixed_kit_policy_event_binding';`),'true');
 eq(await business(),businessBefore);eq(await scalar('select count(*) from public.payment_transactions;'),'0');
 console.log(`Mixed-kit staff writes: ${checks} authenticated exact-review/withdrawal/constraint-flush/receipt/replay/authority/lock/race/independent-DAL-proof/no-stock-or-payment assertions passed. No UI/action or hosted transport.`);
 await onFixture?.({...f,policyBusinessState:businessBefore,readPolicyBusinessState:business});
 return checks;
}
