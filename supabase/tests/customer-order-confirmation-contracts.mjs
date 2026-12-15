import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
export async function runCustomerOrderConfirmationContracts(adapter,here){
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',other='cb100000-0000-4000-8000-000000000003',seller='cb100000-0000-4000-8000-000000000001',variant='cb600000-0000-4000-8000-000000000001',batch='cb700000-0000-4000-8000-000000000001';
 const identity=(actor=buyer)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),quote=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`;
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},deep=(...v)=>{assert.deepEqual(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;},deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`),lines=[{variant_id:variant,batch_id:batch,quantity:2}];
 await adapter.exec(`update public.tenants set status='active';update public.fulfillment_provider_accounts set status='active';update app_private.organization_pricing_settings set mode='standard' where tenant_id='${owner}';
  update public.bulk_buyer_accounts set shipping_cents=0,tax_basis_points=0 where id='${account}';update public.bulk_buyer_catalog set unit_price_cents=1000,minimum_quantity=1,quantity_increment=1,maximum_quantity=10,price_tiers='[]' where account_id='${account}';`);
 const submit=(key,input=lines,total=2000,note='Fictional original note')=>`select public.submit_bulk_buyer_order('${key}','${account}',${quote(input)},${total},${note===null?'null':`'${note.replaceAll("'","''")}'`});`;
 const readSql=key=>`select public.read_customer_order_confirmation('${account}','${key}');`,read=async key=>parse(await adapter.exec(identity()+readSql(key)));
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(b) order by id) from public.batches b),(select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b),
  (select count(*) from public.fulfillment_stock_ledger),(select jsonb_agg(to_jsonb(o) order by id) from public.orders o),(select count(*) from public.order_items),(select jsonb_agg(to_jsonb(r) order by id) from public.order_inventory_reservations r),
  (select count(*) from public.bulk_buyer_audit),(select count(*) from public.bulk_buyer_orders),(select count(*) from app_private.customer_order_confirmations),(select count(*) from public.payment_transactions));`);
 for(const role of ['authenticated','anon','service_role']){
  eq(await scalar(`select has_function_privilege('${role}','public.read_customer_order_confirmation(uuid,uuid)','EXECUTE');`),role==='authenticated'?'true':'false');
  eq(await scalar(`select has_table_privilege('${role}','app_private.customer_order_confirmations','SELECT');`),'false');
  eq(await scalar(`select has_table_privilege('${role}','app_private.customer_order_confirmations','INSERT');`),'false');
  eq(await scalar(`select has_function_privilege('${role}','app_private.record_customer_order_confirmation(uuid,uuid,uuid)','EXECUTE');`),'false');
 }
 const before=await scalar('select count(*) from app_private.customer_order_confirmations;'),key=randomUUID(),saved=parse(await adapter.exec(identity()+submit(key)));
 eq(await scalar('select count(*) from app_private.customer_order_confirmations;'),String(Number(before)+1));
 const proof=await read(key);eq(proof.confirmation.order_id,saved.order_id);eq(proof.confirmation.actor_user_id,buyer);eq(proof.confirmation.request_id,key);eq(proof.confirmation.snapshot.payment_status_at_submission,'pending');eq(proof.confirmation.snapshot.hold_code_at_submission,'payment_review');
 const {CustomerOrderConfirmationReadSchema}=loadProduction('lib/customer-portal/order-confirmation-contracts.ts');ok(CustomerOrderConfirmationReadSchema.safeParse(proof).success);
 const stable=await state();deep(await read(key),proof);eq((await read(randomUUID())).confirmation,null);eq(await state(),stable);
 for(const actor of [other,seller])await deny(identity(actor)+readSql(key),/42501/);
 for(const role of ['anon','service_role'])await deny(`set role ${role};${readSql(key)}`,/42501/);
 await deny(`${identity()}select public.read_customer_order_confirmation('${account}',null);`,/22023/);
 // A second explicitly approved fictional buyer on the same account still
 // cannot read another actor's confirmation by guessing its request UUID.
 await adapter.exec(`insert into public.bulk_buyer_members(account_id,user_id) values('${account}','${other}');`);
 eq(parse(await adapter.exec(identity(other)+readSql(key))).confirmation,null);eq(await state(),stable);
 for(const sql of [
  `update app_private.customer_order_confirmations set snapshot='{}' where order_id='${saved.order_id}';`,
  `delete from app_private.customer_order_confirmations where order_id='${saved.order_id}';`,
  `update public.bulk_buyer_orders set request_payload='{}' where order_id='${saved.order_id}';`,
  `delete from public.bulk_buyer_orders where order_id='${saved.order_id}';`,
  `update public.bulk_buyer_audit set actor_id='${other}' where id='${proof.confirmation.audit_id}';`,
  `delete from public.bulk_buyer_audit where id='${proof.confirmation.audit_id}';`])await deny(sql,/immutable/);
 eq(await state(),stable);
 const replay=parse(await adapter.exec(identity()+submit(key)));eq(replay.order_id,saved.order_id);eq(replay.replayed,true);eq(await state(),stable);
 await deny(identity()+submit(key,lines,2000,'Different note'),/request_conflict/);eq(await state(),stable);
 // Post-capture cancellation is legitimate. It restores stock once and cannot
 // rewrite original pending/payment-review proof or make replay allocate again.
 await adapter.exec(`${identity()}select public.cancel_bulk_buyer_order('${saved.order_id}',gen_random_uuid());`);
 const cancelled=await state();deep(await read(key),proof);eq(parse(await adapter.exec(identity()+submit(key))).order_id,saved.order_id);eq(await state(),cancelled);
 // Customer/source commerce holds do not erase original submission evidence.
 await adapter.exec(`update public.customers set status='blocked' where id=(select customer_id from public.bulk_buyer_accounts where id='${account}');`);
 deep(await read(key),proof);eq(parse(await adapter.exec(identity()+submit(key))).replayed,true);eq(await state(),cancelled);
 await adapter.exec(`update public.customers set status='active' where id=(select customer_id from public.bulk_buyer_accounts where id='${account}');`);
 await adapter.exec(`update public.bulk_buyer_members set active=false where account_id='${account}' and user_id='${buyer}';`);
 await deny(identity()+readSql(key),/42501/);eq(await state(),cancelled);
 await adapter.exec(`update public.bulk_buyer_members set active=true where account_id='${account}' and user_id='${buyer}';`);
 // A late capture failure rolls back the entire original order/reservations,
 // stock, existing audit and new receipt; it is not a best-effort side write.
 await adapter.exec(`create function public.synthetic_confirmation_fail() returns trigger language plpgsql as $$begin raise exception 'synthetic_confirmation_fail' using errcode='23514';end$$;
  create trigger synthetic_confirmation_fail before insert on app_private.customer_order_confirmations for each row execute function public.synthetic_confirmation_fail();`);
 const rollbackBefore=await state();await deny(identity()+submit(randomUUID()),/synthetic_confirmation_fail/);eq(await state(),rollbackBefore);
 await adapter.exec('drop trigger synthetic_confirmation_fail on app_private.customer_order_confirmations;drop function public.synthetic_confirmation_fail();');
 // Actual application action: commit + denied proof stays unverified. An
 // original-key retry recovers the same receipt without another reservation.
 let denyProof=true;const invalidations=[],session=async()=>({user:{id:buyer},client:{rpc:async(name,args)=>{
  if(name==='read_customer_order_intent')return {data:parse(await adapter.exec(`${identity()}select public.read_customer_order_intent('${args.p_account}','${args.p_request}');`))};
  if(name==='submit_bulk_buyer_order')return {data:parse(await adapter.exec(identity()+submit(args.p_request,args.p_lines,args.p_expected_total,args.p_notes)))};
  if(denyProof){denyProof=false;return {error:{code:'42501',message:'Private fictional proof failure'}};}
  return {data:await read(args.p_request)};
 }}});
 const mocks={'@/lib/customer-portal/data':{getCustomerPortalSession:session},'./data':{getCustomerPortalSession:session},'next/cache':{revalidatePath:path=>invalidations.push(path)}};
 const {confirmCustomerOrderAction,recoverCustomerOrderAction}=loadProduction('app/order/confirmation-actions.ts',mocks),f=new FormData(),appKey=randomUUID();
 for(const[k,v]of Object.entries({requestId:appKey,actorId:buyer,accountId:account,portal:'customer-test',expectedTotal:'2000',lines:JSON.stringify(lines),notes:'Fictional original note',orderIntent:'product_purchase'}))f.set(k,v);
 const noRegistration=await state();eq((await confirmCustomerOrderAction({},f)).uncertain,true);eq(await state(),noRegistration);
 await adapter.exec(`${identity()}select public.register_customer_order_intent('${account}','${appKey}',${quote({lines,expected_total:2000,notes:'Fictional original note',portal:'customer-test'})});`);
 const unverified=await confirmCustomerOrderAction({},f);eq(unverified.uncertain,true);eq(unverified.saved,undefined);eq(invalidations.length,0);const committed=await state();
 const recovered=await confirmCustomerOrderAction({saved:proof.confirmation},f);ok(recovered.saved,recovered.error);eq(recovered.replayed,true);eq(recovered.saved.request_id,appKey);eq(invalidations.length,2);eq(await state(),committed);
 const readOnly=await recoverCustomerOrderAction({},f);ok(readOnly.saved);eq(readOnly.saved.order_id,recovered.saved.order_id);eq(await state(),committed);
 // Concurrent same-key writes still use the unchanged account serialization.
 const raceKey=randomUUID(),race=await Promise.all([adapter.spawnSql(identity()+submit(raceKey)).done,adapter.spawnSql(identity()+submit(raceKey)).done]);
 for(const r of race)eq(r.status,0,r.stderr);eq(parse(race[0].stdout).order_id,parse(race[1].stdout).order_id);eq(await scalar(`select count(*) from app_private.customer_order_confirmations where account_id='${account}' and request_id='${raceKey}';`),'1');
 // Simulate an unconfirmed pre-migration order by using the exact current
 // function with capture removed in THIS isolated clone, then restore it.
 const definition=await scalar(`select pg_get_functiondef('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)'::regprocedure);`),needle='  perform app_private.record_customer_order_confirmation(order_id,actor,p_request);';ok(definition.includes(needle));
 await adapter.exec(definition.replace(needle,''));const legacyKey=randomUUID();await adapter.exec(identity()+submit(legacyKey));await adapter.exec(definition);
 const legacyBefore=await state();eq((await read(legacyKey)).confirmation,null);eq(parse(await adapter.exec(identity()+submit(legacyKey))).replayed,true);eq((await read(legacyKey)).confirmation,null);eq(await state(),legacyBefore);
 console.log(`Customer order confirmation: ${checks} real immutable capture/ACL/history/rollback/replay/action/concurrency/no-backfill assertions passed.`);return checks;
}
