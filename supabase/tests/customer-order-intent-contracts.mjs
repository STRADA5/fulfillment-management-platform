import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
export async function runCustomerOrderIntentContracts(adapter,here){
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',other='cb100000-0000-4000-8000-000000000003',variant='cb600000-0000-4000-8000-000000000001',batch='cb700000-0000-4000-8000-000000000001';
 const identity=(actor=buyer)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`,scalar=async sql=>(await adapter.exec(sql)).trim();
 const quote=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`,parse=s=>JSON.parse(s.split('\n').find(l=>l.startsWith('{')));
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},deny=async(sql,re)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,re);checks++;};
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`),lines=[{variant_id:variant,batch_id:batch,quantity:2}],payload={lines,expected_total:2000,notes:'Fictional durable request',portal:'customer-test'};
 await adapter.exec(`update public.tenants set status='active';update public.fulfillment_provider_accounts set status='active';update app_private.organization_pricing_settings set mode='standard' where tenant_id='${owner}';
  update public.bulk_buyer_accounts set shipping_cents=0,tax_basis_points=0 where id='${account}';update public.bulk_buyer_catalog set unit_price_cents=1000,minimum_quantity=1,quantity_increment=1,maximum_quantity=10,price_tiers='[]' where account_id='${account}';`);
 const register=(key,input=payload)=>`select public.register_customer_order_intent('${account}','${key}',${quote(input)});`,readSql=key=>`select public.read_customer_order_intent('${account}','${key}');`,abandon=key=>`select public.abandon_customer_order_intent('${account}','${key}');`;
 const submit=(key,input=payload)=>`select public.submit_bulk_buyer_order('${key}','${account}',${quote(input.lines)},${input.expected_total},${input.notes===null?'null':`'${input.notes.replaceAll("'","''")}'`});`;
 const read=async key=>parse(await adapter.exec(identity()+readSql(key)));
 const stock=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(b) order by id) from public.batches b),(select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b),
  (select count(*) from public.fulfillment_stock_ledger),(select jsonb_agg(to_jsonb(o) order by id) from public.orders o),(select count(*) from public.order_items),(select jsonb_agg(to_jsonb(r) order by id) from public.order_inventory_reservations r),(select count(*) from public.payment_transactions));`);
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(i) order by request_id) from app_private.customer_order_intents i),(select jsonb_agg(to_jsonb(c) order by request_id) from app_private.customer_order_intent_closures c),(select count(*) from public.bulk_buyer_audit),(select count(*) from app_private.customer_order_confirmations));`);
 const {CustomerOrderIntentReadSchema,CustomerOrderIntentIndexSchema}=loadProduction('lib/customer-portal/order-intent-contracts.ts');
 for(const role of ['authenticated','anon','service_role']){
  for(const signature of ['register_customer_order_intent(uuid,uuid,jsonb)','read_customer_order_intent(uuid,uuid)','abandon_customer_order_intent(uuid,uuid)','list_customer_order_intents(uuid,timestamp with time zone,uuid)'])eq(await scalar(`select has_function_privilege('${role}','public.${signature}','EXECUTE');`),role==='authenticated'?'true':'false');
  for(const table of ['customer_order_intents','customer_order_intent_closures'])for(const privilege of ['SELECT','INSERT','UPDATE','DELETE'])eq(await scalar(`select has_table_privilege('${role}','app_private.${table}','${privilege}');`),'false');
  eq(await scalar(`select has_function_privilege('${role}','app_private.lock_customer_order_intent_account(uuid)','EXECUTE');`),'false');
 }
 const key=randomUUID(),beforeStock=await stock();eq(parse(await adapter.exec(identity()+register(key))).replayed,false);eq(await stock(),beforeStock);
 const prepared=await read(key);eq(prepared.intent.state,'prepared');eq(prepared.intent.closure,null);eq(prepared.intent.confirmation,null);deep(prepared.intent.payload,payload);ok(CustomerOrderIntentReadSchema.safeParse(prepared).success);
 const unchanged=await state();eq(parse(await adapter.exec(identity()+register(key))).replayed,true);eq(await state(),unchanged);eq((await read(randomUUID())).intent,null);eq(await state(),unchanged);
 await deny(identity()+register(key,{...payload,notes:'Changed original note'}),/23505/);eq(await state(),unchanged);
 // Another approved member still cannot see or close this actor's intent.
 await adapter.exec(`insert into public.bulk_buyer_members(account_id,user_id) values('${account}','${other}');`);
 eq(parse(await adapter.exec(identity(other)+readSql(key))).intent,null);eq(parse(await adapter.exec(`${identity(other)}select public.list_customer_order_intents('${account}');`)).items.length,0);
 await deny(identity(other)+register(key),/23505/);await deny(identity(other)+abandon(key),/42501/);
 for(const role of ['anon','service_role'])await deny(`set role ${role};${readSql(key)}`,/42501/);
 // A busy/in-flight account cannot be mistaken for a prepared/absent verdict.
 await adapter.withHeldSql(`select id from public.bulk_buyer_accounts where id='${account}' for update;`,async()=>{
  await deny(identity()+readSql(key),/40001/);await deny(`${identity()}select public.list_customer_order_intents('${account}');`,/40001/);await deny(identity()+abandon(key),/40001/);await deny(identity()+register(key),/40001/);
 });
 eq(await stock(),beforeStock);eq(await state(),unchanged);
 for(const input of [{...payload,extra:true},{...payload,expected_total:'2000'},{...payload,notes:''},{...payload,notes:' trailing '},{...payload,portal:'wrong/context'},
  {...payload,lines:[{...lines[0],quantity:'2'}]},{...payload,lines:[{...lines[0],quantity:1.5}]},{...payload,lines:[{...lines[0],unit_price_cents:1}]},{...payload,lines:[...lines,...lines]}])await deny(identity()+register(randomUUID(),input),/22023/);
 eq(await state(),unchanged);eq(await stock(),beforeStock);
 // Immutable input/label/audit identity, not mutable or administrator-editable history.
 for(const sql of [`update app_private.customer_order_intents set payload='{}' where request_id='${key}';`,`delete from app_private.customer_order_intents where request_id='${key}';`,
  `update public.bulk_buyer_audit set action='changed' where id='${prepared.intent.audit_id}';`,`delete from public.bulk_buyer_audit where id='${prepared.intent.audit_id}';`])await deny(sql,/immutable/);
 eq(parse(await adapter.exec(identity()+abandon(key))).replayed,false);eq((await read(key)).intent.state,'abandoned');ok(CustomerOrderIntentReadSchema.safeParse(await read(key)).success);eq(await stock(),beforeStock);
 const abandonedState=await state();eq(parse(await adapter.exec(identity()+abandon(key))).replayed,true);eq(parse(await adapter.exec(identity()+register(key))).replayed,true);eq(await state(),abandonedState);
 await deny(identity()+submit(key),/customer_intent_abandoned/);eq(await stock(),beforeStock);eq(await state(),abandonedState);
 const abandoned=await read(key);for(const sql of [`delete from app_private.customer_order_intent_closures where request_id='${key}';`,`update app_private.customer_order_intent_closures set disposition='submitted' where request_id='${key}';`,
  `update public.bulk_buyer_audit set actor_id='${other}' where id='${abandoned.intent.closure.audit_id}';`])await deny(sql,/immutable/);
 // Registered order success atomically creates its original receipt + closure.
 const orderKey=randomUUID();await adapter.exec(identity()+register(orderKey));const order=parse(await adapter.exec(identity()+submit(orderKey))).order_id,submitted=await read(orderKey);
 eq(submitted.intent.state,'submitted');eq(submitted.intent.closure.order_id,order);eq(submitted.intent.confirmation.order_id,order);ok(CustomerOrderIntentReadSchema.safeParse(submitted).success);
 const submittedStock=await stock(),submittedState=await state();await deny(identity()+abandon(orderKey),/already_submitted/);eq(parse(await adapter.exec(identity()+submit(orderKey))).order_id,order);eq(await stock(),submittedStock);eq(await state(),submittedState);
 await adapter.exec(`${identity()}select public.cancel_bulk_buyer_order('${order}',gen_random_uuid());`);const cancelledStock=await stock();eq((await read(orderKey)).intent.state,'submitted');eq((await read(orderKey)).intent.confirmation.snapshot.payment_status_at_submission,'pending');await deny(identity()+abandon(orderKey),/already_submitted/);eq(await stock(),cancelledStock);
 // A stale/untrusted reviewed total is not a price approval or stock claim.
 const staleKey=randomUUID(),staleInput={...payload,expected_total:1};await adapter.exec(identity()+register(staleKey,staleInput));const staleState=await state();await deny(identity()+submit(staleKey,staleInput),/price_changed/);eq((await read(staleKey)).intent.state,'prepared');eq(await stock(),cancelledStock);eq(await state(),staleState);await adapter.exec(identity()+abandon(staleKey));
 // No backfill can turn an already submitted legacy key into a prepared intent.
 const legacyKey=randomUUID(),legacy=parse(await adapter.exec(identity()+submit(legacyKey))).order_id;await deny(identity()+register(legacyKey),/existing_order_requires_review/);eq((await read(legacyKey)).intent,null);await adapter.exec(`${identity()}select public.cancel_bulk_buyer_order('${legacy}',gen_random_uuid());`);
 // Late durable closure failure rolls the complete canonical order write back.
 const failKey=randomUUID();await adapter.exec(identity()+register(failKey));const failStock=await stock(),failState=await state();
 await adapter.exec(`create function public.synthetic_intent_fail() returns trigger language plpgsql as $$begin raise exception 'synthetic_intent_fail' using errcode='23514';end$$;create trigger synthetic_intent_fail before insert on app_private.customer_order_intent_closures for each row execute function public.synthetic_intent_fail();`);
 await deny(identity()+submit(failKey),/synthetic_intent_fail/);eq(await stock(),failStock);eq(await state(),failState);eq((await read(failKey)).intent.state,'prepared');await adapter.exec('drop trigger synthetic_intent_fail on app_private.customer_order_intent_closures;drop function public.synthetic_intent_fail();');await adapter.exec(identity()+abandon(failKey));
 // Either submission or explicit abandonment wins; never both, and a retained
 // account lock makes an uncommitted operation return busy rather than empty.
 const raceKey=randomUUID();await adapter.exec(identity()+register(raceKey));const race=await Promise.all([adapter.spawnSql(identity()+submit(raceKey)).done,adapter.spawnSql(identity()+abandon(raceKey)).done]);eq(race.filter(r=>r.status===0).length,1);const winner=(await read(raceKey)).intent;ok(['submitted','abandoned'].includes(winner.state));ok(CustomerOrderIntentReadSchema.safeParse(await read(raceKey)).success);if(winner.state==='submitted')await adapter.exec(`${identity()}select public.cancel_bulk_buyer_order('${winner.closure.order_id}',gen_random_uuid());`);else await deny(identity()+submit(raceKey),/abandoned/);
 // Current authority is required; expected commerce holds do not erase history.
 await adapter.exec(`update public.customers set status='blocked' where id=(select customer_id from public.bulk_buyer_accounts where id='${account}');`);eq((await read(orderKey)).intent.state,'submitted');eq(parse(await adapter.exec(identity()+register(orderKey))).replayed,true);
 await adapter.exec(`update public.bulk_buyer_members set active=false where account_id='${account}' and user_id='${buyer}';`);await deny(identity()+readSql(key),/42501/);await deny(identity()+register(key),/42501/);await deny(identity()+abandon(key),/42501/);await adapter.exec(`update public.bulk_buyer_members set active=true where account_id='${account}' and user_id='${buyer}';update public.customers set status='active' where id=(select customer_id from public.bulk_buyer_accounts where id='${account}');`);
 // Bounded microsecond paging exposes only this actor and account. Registration
 // is not a reservation, even for many retained reviews of the same products.
 const pagingStock=await stock();await adapter.exec(`${identity()}do $$begin for n in 1..52 loop perform public.register_customer_order_intent('${account}',gen_random_uuid(),${quote(payload)});end loop;end$$;`);
 const first=parse(await adapter.exec(`${identity()}select public.list_customer_order_intents('${account}');`));eq(first.items.length,50);ok(first.next_cursor);ok(CustomerOrderIntentIndexSchema.safeParse(first).success);const cursor=first.next_cursor;
 const second=parse(await adapter.exec(`${identity()}select public.list_customer_order_intents('${account}','${cursor.registered_at}','${cursor.request_id}');`));ok(second.items.length>0);eq(second.next_cursor,null);ok(CustomerOrderIntentIndexSchema.safeParse(second).success);eq(new Set([...first.items,...second.items].map(i=>i.request_id)).size,first.items.length+second.items.length);eq(await stock(),pagingStock);
 // Production actions/readers: commit + unavailable follow-up is uncertain,
 // exact original registration recovers without a new order or another audit.
 let denyRead=true;const calls=[],invalidations=[],session=async()=>({user:{id:buyer},client:{rpc:async(name,args)=>{
  calls.push(name);if(name==='register_customer_order_intent')return {data:parse(await adapter.exec(identity()+register(args.p_request,args.p_input)))};
  if(name==='abandon_customer_order_intent')return {data:parse(await adapter.exec(identity()+abandon(args.p_request)))};
  if(denyRead){denyRead=false;return {error:{code:'42501',message:'PRIVATE_SYNTHETIC_PROOF'}};}return {data:await read(args.p_request)};
 }}});
 const mocks={'@/lib/customer-portal/data':{getCustomerPortalSession:session},'./data':{getCustomerPortalSession:session},'next/cache':{revalidatePath:p=>invalidations.push(p)}},actions=loadProduction('app/order/intent-actions.ts',mocks),f=new FormData(),appKey=randomUUID();
 for(const[k,v]of Object.entries({requestId:appKey,actorId:buyer,accountId:account,portal:'customer-test',expectedTotal:'2000',lines:JSON.stringify(lines),notes:payload.notes}))f.set(k,v);
 eq((await actions.registerCustomerOrderIntentAction({},f)).uncertain,true);eq(invalidations.length,0);const registeredState=await state();eq((await actions.registerCustomerOrderIntentAction({},f)).intent.state,'prepared');eq(await state(),registeredState);eq(await stock(),pagingStock);ok(calls.every(n=>n!=='submit_bulk_buyer_order'));
 const end=new FormData();for(const[k,v]of Object.entries({accountId:account,requestId:appKey,actorId:buyer,abandon:'yes'}))end.set(k,v);eq((await actions.abandonCustomerOrderIntentAction({},end)).intent.state,'abandoned');eq(await stock(),pagingStock);
 console.log(`Customer order intents: ${checks} real registration/immutable history/locked discovery/abandonment/submit race/rollback/authority/application assertions passed.`);return checks;
}
