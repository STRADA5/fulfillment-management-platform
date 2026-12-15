import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {catalogJson as q} from './reviewed-catalog-helper.mjs';
export async function runMixedKitStaffContracts(adapter,here,f,{onFixture}={}){
 const {owner,account,otherAccount,seller,buyer,outsider,store,state,refreshPolicy}=f;
 const c=loadProduction('lib/customer-portal/mixed-kit-staff-contracts.ts'),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{')));
 const scalar=async sql=>(await adapter.exec(sql)).trim();let checks=0;
 const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const claims=(actor=seller)=>`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const identity=(actor=seller)=>`set role authenticated;${claims(actor)}`;
 const contextSql=`select public.read_fulfillment_mixed_kit_policy_context('${owner}','${account}');`;
 const historySql=(before=null,which=account)=>`select public.list_fulfillment_mixed_kit_policy_history('${owner}','${which}',${before===null?'null':`'${before}'`});`;
 const lookupSql=(key,which=account)=>`select public.read_fulfillment_mixed_kit_policy_request('${owner}','${which}','${key}');`;
 const readHistory=async(before=null,which=account)=>{const v=parse(await adapter.exec(identity()+historySql(before,which)));const p=c.MixedKitStaffHistorySchema.safeParse(v);ok(p.success,JSON.stringify(p.error));return v;};
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 const baseline=await state();await adapter.exec(readFileSync(join(here,'../proposed-mixed-kit-staff-reads.sql'),'utf8'));eq(await state(),baseline);
 const current=parse(await adapter.exec(identity()+contextSql));ok(c.MixedKitStaffContextReadSchema.safeParse(current).success);eq(current.actor_user_id,seller);eq(current.account_id,account);eq(await state(),baseline);
 const history=await readHistory();ok(history.latest);eq(history.latest.owner_tenant_id,owner);eq(history.latest.account_id,account);eq(history.latest.request_proof.result.replayed,false);eq(await state(),baseline);
 const original=parse(await adapter.exec(identity()+lookupSql(history.latest.request_id)));ok(c.MixedKitStaffRequestReadSchema.safeParse(original).success);deep(original.event,history.latest);eq(await state(),baseline);
 const absent=parse(await adapter.exec(identity()+lookupSql(randomUUID())));eq(absent.event,null);ok(c.MixedKitStaffRequestReadSchema.safeParse(absent).success);eq(await state(),baseline);
 const empty=await readHistory(null,otherAccount);eq(empty.latest,null);deep(empty.items,[]);eq(empty.next_cursor,null);eq(await state(),baseline);
 for(const role of ['anon','service_role'])for(const sql of [contextSql,historySql(),lookupSql(history.latest.request_id)]){await deny(`set role ${role};${claims()}${sql}`,/42501/);eq(await state(),baseline);}
 for(const actor of [buyer,outsider,'cb100000-0000-4000-8000-000000000004'])for(const sql of [contextSql,historySql(),lookupSql(history.latest.request_id)]){await deny(identity(actor)+sql,/42501/);eq(await state(),baseline);}
 await deny(`set role authenticated;set request.jwt.claims='{}';${historySql()}`,/42501/);
 await deny(identity()+historySql(null,'cb500000-0000-4000-8000-999999999999'),/42501/);
 for(const value of ['0','01','-1','x','1e2','9223372036854775808'])await deny(identity()+historySql(value),/22023/);
 await readHistory('9223372036854775807');eq(await state(),baseline);
 // Historical evidence remains readable under a held source; current review
 // context remains unavailable. Neither route reactivates commerce or stock.
 await adapter.withRolledBackSql(`update public.fulfillment_locations set status='held' where id='${store}';`,async tx=>{
  const r=await tx(identity()+historySql()),v=(Array.isArray(r)?r.at(-1):r).rows[0].list_fulfillment_mixed_kit_policy_history;ok(c.MixedKitStaffHistorySchema.safeParse(v).success);deep(v.latest,history.latest);
 });eq(await state(),baseline);
 await adapter.withRolledBackSql(`update public.fulfillment_locations set status='held' where id='${store}';`,async tx=>{await assert.rejects(tx(identity()+contextSql),e=>e.code==='23514');checks++;});eq(await state(),baseline);
 for(const sql of [contextSql,historySql(),lookupSql(history.latest.request_id)]){
  await adapter.withRolledBackSql(`update public.tenant_members set status='disabled' where tenant_id='${owner}' and user_id='${seller}';`,async tx=>{await assert.rejects(tx(identity()+sql),e=>e.code==='42501');checks++;});eq(await state(),baseline);
 }
 for(const hold of [`select id from public.bulk_buyer_accounts where id='${account}' for update`,
  `select id from public.tenant_members where tenant_id='${owner}' and user_id='${seller}' for update`,
  `select id from app_private.mixed_kit_policy_events where id='${history.latest.id}' for update`,
  `select request_id from public.fulfillment_access_request_receipts where actor_user_id='${seller}' and request_id='${history.latest.request_id}' for update`]){
  await adapter.withHeldSql(hold,()=>deny(identity()+historySql(),/40001/));eq(await state(),baseline);
 }
 await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${seller}:${history.latest.request_id}',0));`,()=>deny(identity()+lookupSql(history.latest.request_id),/40001/));eq(await state(),baseline);
 // Only canonical synthetic policy writers add historical fixture rows. All
 // application-role write helpers remain inaccessible; no grant is added.
 for(let n=0;n<12;n++)await refreshPolicy();
 let before=null,all=[],page;const seeded=await state();do{page=await readHistory(before);all.push(...page.items);before=page.next_cursor;}while(before);
 eq(new Set(all.map(e=>e.id)).size,all.length);eq(all.length,Number(await scalar(`select count(*) from app_private.mixed_kit_policy_events where account_id='${account}';`)));ok(all.length>10);eq(await state(),seeded);
 const last=await readHistory('1');deep(last.items,[]);eq(last.latest.id,all[0].id);eq(await state(),seeded);
 // A new canonical revocation is historical withdrawal, never not-scoped or
 // permission to fall back. Reading it preserves the withdrawn state.
 await adapter.exec(claims()+`select app_private.revoke_mixed_kit_policy('${owner}','${account}','${all[0].id}','SYNTHETIC-STAFF-READ-REVOKE','${randomUUID()}');`);
 const revokedState=await state(),revoked=await readHistory();eq(revoked.latest.decision,'revoked');eq(revoked.latest.previous_policy_id,all[0].id);eq(await state(),revokedState);
 const schemas=[['app_mixed_kit_staff_api','read_context','uuid,uuid',true],['app_mixed_kit_staff_api','read_history','uuid,uuid,text',true],['app_mixed_kit_staff_api','read_request','uuid,uuid,uuid',true],
  ['public','read_fulfillment_mixed_kit_policy_context','uuid,uuid',false],['public','list_fulfillment_mixed_kit_policy_history','uuid,uuid,text',false],['public','read_fulfillment_mixed_kit_policy_request','uuid,uuid,uuid',false]];
 for(const [schema,name,args,definer]of schemas){const signature=`${schema}.${name}(${args})`,flags=parse(await adapter.exec(`select jsonb_build_object('definer',prosecdef,'config',proconfig) from pg_proc where oid='${signature}'::regprocedure;`));eq(flags.definer,definer);deep(flags.config,['search_path=""']);for(const role of ['anon','authenticated','service_role'])eq(await scalar(`select has_function_privilege('${role}','${signature}','EXECUTE');`),String(role==='authenticated'));}
 eq(await scalar(`select has_schema_privilege('authenticated','app_private','USAGE');`),'false');
 for(const signature of ['confirm_mixed_kit_policy_review(uuid,uuid,jsonb,jsonb,uuid)','revoke_mixed_kit_policy(uuid,uuid,uuid,text,uuid)','mixed_kit_policy_event_proof(uuid,uuid,uuid)'])eq(await scalar(`select has_function_privilege('authenticated','app_private.${signature}','EXECUTE');`),'false');
 eq(await scalar(`select prosecdef from pg_proc where oid='app_private.check_mixed_kit_policy_event()'::regprocedure;`),'false');
 // Actual server-only DAL over the three actual authenticated read RPCs.
 const calls=[],scope={owner_tenant_id:owner,account_id:account,actor_user_id:seller};
 const api=loadProduction('lib/customer-portal/mixed-kit-staff.ts',{'./access-approval':{getCustomerApprovalSession:async()=>({user:{id:seller},client:{rpc:async(name,a)=>{calls.push(name);let sql;
   if(name==='read_fulfillment_mixed_kit_policy_context')sql=contextSql;
   if(name==='list_fulfillment_mixed_kit_policy_history')sql=historySql(a.p_before);
   if(name==='read_fulfillment_mixed_kit_policy_request')sql=lookupSql(a.p_request);
   assert.ok(sql);return {data:parse(await adapter.exec(identity()+sql)),error:null};}}})}});
 eq((await api.readMixedKitStaffContext(scope)).context.previous_policy_id,revoked.latest.id);
 eq((await api.listMixedKitStaffHistory(scope)).latest.decision,'revoked');eq((await api.readMixedKitStaffRequest({...scope,request_id:revoked.latest.request_id})).event.id,revoked.latest.id);
 deep(calls,['read_fulfillment_mixed_kit_policy_context','list_fulfillment_mixed_kit_policy_history','read_fulfillment_mixed_kit_policy_request']);eq(await state(),revokedState);
 eq(await scalar('select count(*) from public.payment_transactions;'),'0');
 console.log(`Mixed-kit staff evidence: ${checks} real verified-staff/account/held-context/history/original-receipt/pagination/withdrawal/ACL/busy/no-read-write assertions passed. No exposed policy writer or hosted transport.`);
 await onFixture?.(f);
 return checks;
}
