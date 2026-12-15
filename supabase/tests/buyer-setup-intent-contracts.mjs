import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
export async function runBuyerSetupIntentContracts(adapter,here){
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000003',location='cb400000-0000-4000-8000-000000000001',peer=randomUUID();
 await adapter.exec(`update public.tenants set status='active' where id='${owner}';insert into auth.users(id,email,email_confirmed_at) values('${peer}','peer-intent@example.test',now());insert into public.profiles(id,email) values('${peer}','peer-intent@example.test');insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values('${owner}','${peer}','admin','active','tenant');`);
 const identity=(who=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${who}","role":"authenticated"}';`;
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=s=>JSON.parse(s.split('\n').find(v=>v.startsWith('{'))),q=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`;
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;},deny=async(sql,re)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,re);checks++;};
 const context=parse(await adapter.exec(identity()+`select public.read_fulfillment_buyer_account_setup_context('${owner}','${location}');`));
 const input={name:'Fictional durable setup',email:'intent@example.test',line1:'5 Fictional Street',line2:'',city:'Reno',region:'NV',postal_code:'89501',shipping_cents:1234,tax_basis_points:725,pricing_tier:'tier_2',fulfillment_location_id:location};
 const review={reference:'Fictional durable review',address_checked:true,terms_checked:true,source_checked:true};
 const reg=(key,value=input,ctx=context)=>`select public.register_fulfillment_buyer_setup_intent('${owner}',${q(value)},${q(ctx)},${q(review)},'${key}');`;
 const confirm=key=>`select public.confirm_fulfillment_buyer_account_setup('${owner}',${q(input)},${q(context)},${q(review)},'${key}');`;
 const read=key=>`select public.read_fulfillment_buyer_setup_intent('${owner}','${key}');`,abandon=(key,reason='Fictional deliberate abandonment')=>`select public.abandon_fulfillment_buyer_setup_intent('${owner}','${key}','${reason}');`;
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_accounts x),(select jsonb_agg(to_jsonb(x) order by id) from public.customers x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.customer_addresses x),(select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_audit x),
  (select jsonb_agg(to_jsonb(x) order by actor_user_id,request_id) from public.fulfillment_access_request_receipts x),(select jsonb_agg(to_jsonb(x) order by id) from app_private.buyer_setup_intents x),
  (select jsonb_agg(to_jsonb(x) order by intent_id) from app_private.buyer_setup_intent_terminals x),(select jsonb_agg(to_jsonb(x) order by id) from app_private.buyer_account_setup_events x));`);
 const accounts=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_accounts x),(select jsonb_agg(to_jsonb(x) order by id) from public.customers x),(select jsonb_agg(to_jsonb(x) order by id) from public.customer_addresses x));`);
 const business=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by id) from public.tenant_members x),(select jsonb_agg(to_jsonb(x) order by account_id,user_id) from public.bulk_buyer_members x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_catalog x),(select jsonb_agg(to_jsonb(x) order by tenant_id) from app_private.organization_pricing_settings x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_balances x),(select jsonb_agg(to_jsonb(x) order by id) from public.batches x),
  (select count(*) from public.orders),(select count(*) from public.order_inventory_reservations),(select count(*) from public.payment_transactions));`);
 const base=await business(),before=await state();
 for(const role of ['anon','authenticated','service_role']){
  eq(await scalar(`select has_function_privilege('${role}','public.configure_bulk_buyer_account(uuid,jsonb,uuid)','EXECUTE');`),'false');
  eq(await scalar(`select has_function_privilege('${role}','app_private.create_reviewed_buyer_account_core(uuid,jsonb,jsonb,jsonb,uuid)','EXECUTE');`),'false');
  for(const signature of ['register_fulfillment_buyer_setup_intent(uuid,jsonb,jsonb,jsonb,uuid)','read_fulfillment_buyer_setup_intent(uuid,uuid)','abandon_fulfillment_buyer_setup_intent(uuid,uuid,text)','list_fulfillment_buyer_setup_intents(uuid,uuid)'])eq(await scalar(`select has_function_privilege('${role}','public.${signature}','EXECUTE');`),role==='authenticated'?'true':'false');
  for(const table of ['buyer_setup_intents','buyer_setup_intent_terminals'])for(const privilege of ['SELECT','INSERT','UPDATE','DELETE'])eq(await scalar(`select has_table_privilege('${role}','app_private.${table}','${privilege}');`),'false');
 }
 await deny(identity()+`select public.configure_bulk_buyer_account('${owner}',${q(input)},'${randomUUID()}');`,/42501/);
 await deny(identity()+confirm(randomUUID()),/23514.*preparation_required/);eq(await state(),before);
 await deny(identity(buyer)+reg(randomUUID()),/42501/);await deny(identity(buyer)+read(randomUUID()),/42501/);eq(await state(),before);
 const key=randomUUID(),beforeAccounts=await accounts(),pair=await Promise.all([adapter.spawnSql(identity()+reg(key)).done,adapter.spawnSql(identity()+reg(key)).done]);for(const r of pair)eq(r.status,0,r.stderr);
 const prepared=parse(pair[0].stdout),contracts=loadProduction('lib/customer-portal/setup-intent-contracts.ts');ok(contracts.BuyerSetupIntentLookupSchema.safeParse(prepared).success);deep(prepared,parse(pair[1].stdout));eq(prepared.intent.terminal,null);deep(prepared.intent.input,input);eq(await accounts(),beforeAccounts);eq(await business(),base);
 const registered=await state();deep(parse(await adapter.exec(identity()+read(key))),prepared);eq(await state(),registered);eq(parse(await adapter.exec(identity(peer)+read(key))).intent,null);
 await deny(identity()+reg(key,{...input,name:'Changed draft'}),/23505/);eq(await state(),registered);
 await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key}',0));`,async()=>{await deny(identity()+read(key),/40001/);});eq(await state(),registered);
 for(const sql of [`update app_private.buyer_setup_intents set input='{}' where id='${prepared.intent.id}'`,`delete from public.bulk_buyer_audit where id='${prepared.intent.audit_id}'`]){await deny(sql,/42501/);eq(await state(),registered);}
 const failKey=randomUUID();await adapter.exec(`create function public.synthetic_fail_intent() returns trigger language plpgsql as $$begin if new.request_id='${failKey}'::uuid then raise exception 'synthetic_intent_failure';end if;return new;end$$;create trigger synthetic_fail_intent before insert on app_private.buyer_setup_intents for each row execute function public.synthetic_fail_intent();`);
 await deny(identity()+reg(failKey),/synthetic_intent_failure/);eq(await state(),registered);await adapter.exec('drop trigger synthetic_fail_intent on app_private.buyer_setup_intents;drop function public.synthetic_fail_intent();');
 // A late terminal failure must roll back account/address/event/receipt, while
 // preserving the already committed original prepared draft for recovery.
 await adapter.exec(`create function public.synthetic_fail_terminal() returns trigger language plpgsql as $$begin if new.intent_id='${prepared.intent.id}'::uuid then raise exception 'synthetic_terminal_failure';end if;return new;end$$;create trigger synthetic_fail_terminal before insert on app_private.buyer_setup_intent_terminals for each row execute function public.synthetic_fail_terminal();`);
 await deny(identity()+confirm(key),/synthetic_terminal_failure/);eq(await state(),registered);await adapter.exec('drop trigger synthetic_fail_terminal on app_private.buyer_setup_intent_terminals;drop function public.synthetic_fail_terminal();');
 const internal=identity().replace('set role authenticated;','');await deny(internal+`select app_private.create_reviewed_buyer_account_core('${owner}',${q(input)},${q(context)},${q(review)},'${randomUUID()}');`,/23514.*intent_terminal_required/);eq(await state(),registered);
 const savedPair=await Promise.all([adapter.spawnSql(identity()+confirm(key)).done,adapter.spawnSql(identity()+confirm(key)).done]);for(const r of savedPair)eq(r.status,0,r.stderr);eq(savedPair.map(r=>parse(r.stdout)).filter(r=>r.replayed).length,1);
 const saved=parse(await adapter.exec(identity()+read(key)));ok(contracts.BuyerSetupIntentLookupSchema.safeParse(saved).success);eq(saved.intent.terminal.status,'saved');eq(saved.intent.terminal.result.request_id,key);eq(await business(),base);
 const savedState=await state();await deny(identity()+abandon(key),/23514/);eq(await state(),savedState);
 await deny(`update app_private.buyer_setup_intent_terminals set result='{}' where intent_id='${prepared.intent.id}';`,/42501/);eq(await state(),savedState);
 const abandonedKey=randomUUID();await adapter.exec(identity()+reg(abandonedKey));const abandonAccounts=await accounts(),abandonedPair=await Promise.all([adapter.spawnSql(identity()+abandon(abandonedKey)).done,adapter.spawnSql(identity()+abandon(abandonedKey)).done]);for(const r of abandonedPair)eq(r.status,0,r.stderr);
 const abandoned=parse(abandonedPair[0].stdout);deep(abandoned,parse(abandonedPair[1].stdout));ok(contracts.BuyerSetupIntentLookupSchema.safeParse(abandoned).success);eq(abandoned.intent.terminal.status,'abandoned');eq(await accounts(),abandonAccounts);
 const abandonedState=await state();await deny(identity()+confirm(abandonedKey),/23514/);await deny(identity()+abandon(abandonedKey,'Changed reason'),/23505/);eq(await state(),abandonedState);deep(parse(await adapter.exec(identity()+reg(abandonedKey))),abandoned);
 const raceKey=randomUUID();await adapter.exec(identity()+reg(raceKey));const accountCount=Number(await scalar('select count(*) from public.bulk_buyer_accounts;'));
 const race=await Promise.all([adapter.spawnSql(identity()+confirm(raceKey)).done,adapter.spawnSql(identity()+abandon(raceKey)).done]);eq(race.filter(r=>r.status===0).length,1);eq(race.filter(r=>r.status===1&&/23514/.test(r.stderr)).length,1);const raceProof=parse(await adapter.exec(identity()+read(raceKey)));ok(contracts.BuyerSetupIntentLookupSchema.safeParse(raceProof).success);eq(Number(await scalar('select count(*) from public.bulk_buyer_accounts;'))-accountCount,raceProof.intent.terminal.status==='saved'?1:0);
 // Observe actual advisory waiting before committing revocation, both while
 // registering a new draft and confirming an already registered original.
 for(const operation of ['register','confirm']){
  const request=randomUUID();if(operation==='confirm')await adapter.exec(identity()+reg(request));const untouched=await state(),marker='setup_intent_wait_'+randomUUID().replaceAll('-','');let pending;
  await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${request}',0));`,async()=>{
   pending=adapter.spawnSql(`/*${marker}*/`+identity()+(operation==='register'?reg(request):confirm(request)));let waiting=false;
   for(let n=0;n<200;n++){if(await scalar(`select exists(select 1 from pg_stat_activity where query like '/*${marker}*/%' and wait_event_type='Lock' and wait_event='advisory');`)==='true'){waiting=true;break;}await delay(10);}ok(waiting);await adapter.exec(`update public.tenant_members set status='disabled' where tenant_id='${owner}' and user_id='${actor}';`);
  });const out=await pending.done;eq(out.status,1);assert.match(out.stderr,/42501/);checks++;eq(await state(),untouched);await adapter.exec(`update public.tenant_members set status='active' where tenant_id='${owner}' and user_id='${actor}';`);
 }
 const pageAccounts=await accounts();for(let n=0;n<53;n++)await adapter.exec(identity()+reg(randomUUID(),{...input,name:'Fictional paging '+n}));eq(await accounts(),pageAccounts);
 let after=null;const ids=[];for(let page=0;page<10;page++){const listing=parse(await adapter.exec(identity()+`select public.list_fulfillment_buyer_setup_intents('${owner}',${after?`'${after}'`:'null'});`));ok(contracts.BuyerSetupIntentListSchema.safeParse(listing).success);ok(listing.items.length<=50);ids.push(...listing.items.map(i=>i.id));if(!listing.next_cursor)break;after=listing.next_cursor;}
 eq(new Set(ids).size,ids.length);eq(ids.length,Number(await scalar(`select count(*) from app_private.buyer_setup_intents where owner_tenant_id='${owner}' and actor_user_id='${actor}';`)));eq(parse(await adapter.exec(identity(peer)+`select public.list_fulfillment_buyer_setup_intents('${owner}',null);`)).items.length,0);
 const actionKey=randomUUID(),calls=[],client={rpc:async(name,args)=>{calls.push(name);const sql=name==='register_fulfillment_buyer_setup_intent'?reg(args.p_request,args.p_input,args.p_context):name==='read_fulfillment_buyer_setup_intent'?read(args.p_request):null;if(!sql)throw Error('Unexpected intent RPC');return{data:parse(await adapter.exec(identity()+sql)),error:null};}};
 const actions=loadProduction('app/(fulfillment)/fulfillment/buyers/setup/intent-actions.ts',{'@/lib/customer-portal/access-approval':{getCustomerApprovalSession:async()=>({client,user:{id:actor}})}}),form=contracts.buyerSetupIntentForm({owner_tenant_id:owner,request_id:actionKey,input,context,review});
 const createdBefore=await accounts(),preparedAction=await actions.prepareBuyerSetupIntentAction({},form);ok(preparedAction.lookup?.intent,JSON.stringify(preparedAction));eq(preparedAction.lookup.intent.terminal,null);deep(calls,['register_fulfillment_buyer_setup_intent','read_fulfillment_buyer_setup_intent']);eq(await accounts(),createdBefore);eq(await business(),base);
 console.log(`Buyer setup durable intents: ${checks} actual preparation/no-account/ACL/immutable/rollback/discovery/recovery/confirm-abandon-race/revocation/application assertions passed.`);return checks;
}
