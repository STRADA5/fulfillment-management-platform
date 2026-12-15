import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {catalogJson as q} from './reviewed-catalog-helper.mjs';

export async function runMixedKitOrderApiContracts(adapter,here,f,{onFixture}={}){
 const {account,buyer,outsider,seller,providerLines,providerKey,providerReview,state}=f;
 const schemas=loadProduction('lib/customer-portal/mixed-kit-order-contracts.ts');
 const claims=(who=buyer)=>`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${who}","role":"authenticated"}';`;
 const identity=(who=buyer)=>`set role authenticated;${claims(who)}`;
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{')));
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;};
 const valid=(schema,v)=>{eq(schemas[schema].safeParse(v).success,true);return v;};
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1);assert.match(r.stderr,pattern);checks++;};
 const abi=await scalar(`select md5(pg_get_functiondef('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)'::regprocedure)||pg_get_functiondef('public.register_customer_order_intent(uuid,uuid,jsonb)'::regprocedure));`);
 const before=await state();await adapter.exec(readFileSync(join(here,'../proposed-mixed-kit-order-api.sql'),'utf8'));eq(await state(),before);
 eq(await scalar(`select md5(pg_get_functiondef('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)'::regprocedure)||pg_get_functiondef('public.register_customer_order_intent(uuid,uuid,jsonb)'::regprocedure));`),abi);
 const readSql=key=>`select public.read_mixed_kit_order_request('${account}','${key}');`;
 // Genuine pre-API gateway outcome reads under the authenticated role.
 const original=valid('MixedKitOrderRequestReadSchema',parse(await adapter.exec(identity()+readSql(providerKey))));
 deep(original.request.review,providerReview);eq(original.request.base_intent.state,'submitted');eq(await state(),before);
 const reviewSql=`select public.review_mixed_kit_order('${account}',${q(providerReview.input)});`;
 const current=valid('MixedKitOrderReviewSchema',parse(await adapter.exec(identity()+reviewSql)));
 const key=randomUUID(),registerSql=`select public.register_mixed_kit_order('${account}','${key}',${q(current)});`,confirmSql=`select public.confirm_mixed_kit_order('${account}','${key}');`;
 const operations=[reviewSql,registerSql,confirmSql,readSql(providerKey)];
 for(const role of ['anon','service_role'])for(const operation of operations){await deny(`set role ${role};${claims()}${operation}`,/42501/);eq(await state(),before);}
 for(const actor of [outsider,seller])for(const operation of operations){await deny(identity(actor)+operation,/42501/);eq(await state(),before);}
 // Verified session, not user-editable metadata, must exist.
 for(const operation of operations){await deny(`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{}';${operation}`,/42501/);eq(await state(),before);}
 await adapter.withRolledBackSql(`update auth.users set email_confirmed_at=null where id='${buyer}'`,async tx=>{
  await assert.rejects(tx(identity()+readSql(providerKey)),e=>e.code==='42501');checks++;
 });eq(await state(),before);
 // Private invoker helpers/tables remain unavailable. Narrow API schema grants
 // neither schema creation nor use of the whole existing private namespace.
 for(const role of ['anon','authenticated','service_role']){
  eq(await scalar(`select has_schema_privilege('${role}','app_mixed_kit_api','CREATE');`),'false');
  eq(await scalar(`select has_schema_privilege('${role}','app_mixed_kit_api','USAGE');`),String(role==='authenticated'));
  for(const table of ['mixed_kit_order_intents','mixed_kit_order_confirmations','mixed_kit_policy_events'])for(const privilege of ['SELECT','INSERT','UPDATE','DELETE'])
   eq(await scalar(`select has_table_privilege('${role}','app_private.${table}','${privilege}');`),'false');
  eq(await scalar(`select has_function_privilege('${role}','app_private.confirm_mixed_kit_order(uuid,uuid)','EXECUTE');`),'false');
 }
 const functions=[['review_mixed_kit_order(uuid,jsonb)','review_order(uuid,jsonb)'],['register_mixed_kit_order(uuid,uuid,jsonb)','register_order(uuid,uuid,jsonb)'],
  ['confirm_mixed_kit_order(uuid,uuid)','confirm_order(uuid,uuid)'],['read_mixed_kit_order_request(uuid,uuid)','read_request(uuid,uuid)']];
 for(const [exposed,hidden]of functions)for(const [schema,name,definer]of [['public',exposed,false],['app_mixed_kit_api',hidden,true]]){
  const flags=parse(await adapter.exec(`select jsonb_build_object('definer',prosecdef,'config',proconfig) from pg_proc where oid='${schema}.${name}'::regprocedure;`));eq(flags.definer,definer);deep(flags.config,['search_path=""']);
  for(const role of ['anon','authenticated','service_role'])eq(await scalar(`select has_function_privilege('${role}','${schema}.${name}','EXECUTE');`),String(role==='authenticated'));
 }
 const prepared=valid('MixedKitOrderRequestReadSchema',parse(await adapter.exec(identity()+registerSql)));eq(prepared.request.base_intent.state,'prepared');
 const preparedState=await state();deep(parse(await adapter.exec(identity()+registerSql)),prepared);eq(await state(),preparedState);
 for(const change of [v=>v.items[0].unit_price_cents++,v=>v.policy_context.record.policy.minimum_total_kits=4]){
  const forged=structuredClone(current);change(forged);await deny(identity()+`select public.register_mixed_kit_order('${account}',gen_random_uuid(),${q(forged)});`,/40001/);eq(await state(),preparedState);
 }
 await adapter.withRolledBackSql(`update public.bulk_buyer_members set active=false where account_id='${account}' and user_id='${buyer}'`,async tx=>{
  await assert.rejects(tx(identity()+confirmSql),e=>e.code==='42501');checks++;
 });eq(await state(),preparedState);
 // Same request, concurrent authenticated sessions: one reservation only.
 const outcomes=await Promise.all([1,2].map(()=>adapter.spawnSql(identity()+confirmSql).done));
 eq(outcomes.some(v=>v.status===0),true);eq(outcomes.every(v=>v.status===0||/40001/.test(v.stderr)),true);
 const saved=valid('MixedKitOrderSubmittedSchema',parse(await adapter.exec(identity()+confirmSql)));eq(saved.replayed,true);
 eq(saved.document.request.confirmation.snapshot.hold_code_at_submission,'payment_review');eq(saved.document.request.confirmation.snapshot.workflow,'client_warehouse');
 eq(await scalar(`select quantity_available from public.batches where id='${providerLines[0].batch_id}';`),'22');
 const committed=await state();deep(parse(await adapter.exec(identity()+readSql(key))),saved.document);eq(await state(),committed);
 await adapter.withRolledBackSql(claims(seller)+`update public.batches set status='held' where id='${providerLines[0].batch_id}'`,async tx=>{
  const r=await tx(identity()+confirmSql);const result=Array.isArray(r)?r.at(-1):r;deep(result.rows[0].confirm_mixed_kit_order.document,saved.document);
 });eq(await state(),committed);
 await adapter.exec(identity()+`select public.cancel_bulk_buyer_order('${saved.document.request.confirmation.order_id}',gen_random_uuid());`);
 eq(await scalar(`select quantity_available from public.batches where id='${providerLines[0].batch_id}';`),'26');
 eq(await scalar('select count(*) from public.payment_transactions;'),'0');
 console.log(`Mixed-kit authenticated API: ${checks} fixed-operation/verified-actor/membership/ACL/independent-proof/race/reservation assertions passed. No hosted activation.`);
 await onFixture?.(f);
 return checks;
}
