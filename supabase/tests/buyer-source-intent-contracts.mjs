// Fictional records only. The supplied adapter is constructed by the isolated
// native runner or in-memory PGlite runner; no target URL/credentials accepted.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002';
const identity=(who=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${who}","role":"authenticated"}';`;
const q=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`,parse=t=>JSON.parse(t.split('\n').find(x=>x.startsWith('{')));
const store='cb400000-0000-4000-8000-000000000001',warehouse='cb400000-0000-4000-8000-000000000002';
let account;const review={reference:'Fictional reviewed account source intent',account_checked:true,source_checked:true,existing_orders_checked:true},input={account_id:null,fulfillment_location_id:store};
const contextSql=()=>`select public.read_fulfillment_buyer_account_source_context('${owner}','${account}','${store}');`;
const args=(key,context,value=input)=>`'${owner}',${q(value)},${q(context)},${q(review)},'${key}'`;
const register=(key,context,value=input)=>`select public.register_fulfillment_buyer_account_source_intent(${args(key,context,value)});`;
const confirm=(key,context,value=input)=>`select public.confirm_fulfillment_buyer_account_source(${args(key,context,value)});`;
const read=key=>`select public.read_fulfillment_buyer_account_source_intent('${owner}','${account}','${key}');`;
const abandon=(key,reason='Fictional deliberate abandonment')=>`select public.abandon_fulfillment_buyer_account_source_intent('${owner}','${account}','${key}','${reason}');`;
async function seed(adapter,here){
 // Native current-schema clones already inherit the complete assertion helper
 // script. The genuine pre-intent clone and fresh PGlite instances do not.
 if((await adapter.exec("select to_regprocedure('public.ok(boolean,text)') is not null;")).trim()!=='true')await adapter.exec(readFileSync(join(here,'assertions.sql'),'utf8'));
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));await adapter.exec(`update public.tenants set status='active' where id in('${owner}','cb200000-0000-4000-8000-000000000002');update public.fulfillment_provider_accounts set status='active';`);
 account=(await adapter.exec(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`)).trim();input.account_id=account;
}
export async function seedPriorAccountSource(adapter,here){
 await seed(adapter,here);const context=parse(await adapter.exec(identity()+contextSql())),key=randomUUID();
 const saved=parse(await adapter.exec(identity()+confirm(key,context)));
 return{context,key,saved};
}
export async function verifyPriorAccountSource(adapter,prior,migration){
 await adapter.exec(migration);const{context,key,saved}=prior;let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;};
 const replay=parse(await adapter.exec(identity()+confirm(key,context)));deep(replay,{...saved,replayed:true});
 eq(parse(await adapter.exec(identity()+read(key))).intent,null,'A genuine committed prefix event is not backfilled as a fabricated intent.');
 deep(parse(await adapter.exec(identity()+`select public.read_fulfillment_buyer_account_source('${owner}','${account}','${key}');`)).event.result,saved);
 const rejection=async sql=>{await assert.rejects(adapter.exec(sql),e=>{assert.match(e.code??e.message,/23514/);return true;});checks++;};
 await rejection(identity()+confirm(randomUUID(),context));
 await rejection(identity()+confirm(key,context,{...input,fulfillment_location_id:warehouse}));
 eq((await adapter.exec(`select count(*) from app_private.buyer_account_source_intents;`)).trim(),'0');
 await adapter.exec(`update public.bulk_buyer_accounts set name='Later prefix account' where id='${account}';`);
 deep(parse(await adapter.exec(identity()+confirm(key,context))),{...saved,replayed:true});
 eq((await adapter.exec(`select name from public.bulk_buyer_accounts where id='${account}';`)).trim(),'Later prefix account');
 console.log(`Pre-intent source history: ${checks} real prefix migration/replay/no-backfill assertions passed.`);return checks;
}
export async function runBuyerSourceIntentContracts(adapter,here){
 await seed(adapter,here);let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const scalar=async sql=>(await adapter.exec(sql)).trim(),context=async(location=warehouse)=>parse(await adapter.exec(identity()+`select public.read_fulfillment_buyer_account_source_context('${owner}','${account}','${location}');`));
 const deny=async(sql,code)=>{if(adapter.spawnSql){const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,code);checks++;}else{await assert.rejects(adapter.exec(sql),e=>{assert.match(e.code??e.message,code);return true;});checks++;}};
 const schemas=loadProduction('lib/customer-portal/source-intent-contracts.ts');
 const business=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by tenant_id) from public.bulk_buyer_portals x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_accounts x),(select jsonb_agg(to_jsonb(x) order by id) from public.tenant_members x),
  (select jsonb_agg(to_jsonb(x) order by tenant_id) from app_private.organization_pricing_settings x),(select jsonb_agg(to_jsonb(x) order by id) from public.batches x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_balances x),(select count(*) from public.orders),(select count(*) from public.payment_transactions),
  (select jsonb_agg(to_jsonb(x) order by kind,subject_key) from app_private.buyer_setup_context_versions x))::text;`);
 const proofState=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by id) from app_private.buyer_account_source_intents x),
  (select jsonb_agg(to_jsonb(x) order by intent_id) from app_private.buyer_account_source_intent_terminals x),(select jsonb_agg(to_jsonb(x) order by id) from app_private.buyer_account_source_events x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_audit x),(select jsonb_agg(to_jsonb(x) order by actor_user_id,request_id) from public.fulfillment_access_request_receipts x))::text;`);
 for(const role of ['anon','authenticated','service_role']){
  for(const name of ['read_fulfillment_buyer_account_source_intent(uuid,uuid,uuid)','register_fulfillment_buyer_account_source_intent(uuid,jsonb,jsonb,jsonb,uuid)','abandon_fulfillment_buyer_account_source_intent(uuid,uuid,uuid,text)','list_fulfillment_buyer_account_source_intents(uuid,uuid,uuid)'])eq(await scalar(`select has_function_privilege('${role}','public.${name}','EXECUTE');`),role==='authenticated'?'true':'false');
  for(const table of ['buyer_account_source_intents','buyer_account_source_intent_terminals'])for(const privilege of ['SELECT','INSERT','UPDATE','DELETE'])eq(await scalar(`select has_table_privilege('${role}','app_private.${table}','${privilege}');`),'false');
  for(const name of ['apply_reviewed_buyer_account_source_core(uuid,jsonb,jsonb,jsonb,uuid)','buyer_account_source_intent_projection(uuid)','check_buyer_account_source_intent_binding()','protect_buyer_account_source_intent_audit()'])eq(await scalar(`select has_function_privilege('${role}','app_private.${name}','EXECUTE');`),'false');
  eq(await scalar(`select has_function_privilege('${role}','public.set_bulk_buyer_account_source(uuid,uuid,integer)','EXECUTE');`),'false');
  eq(await scalar(`select has_function_privilege('${role}','public.manage_bulk_buyer(uuid,text,jsonb)','EXECUTE');`),'false');
 }
 const snap=parse(await adapter.exec(identity()+contextSql())),key=randomUUID(),before=await business(),originalProof=await proofState();
 await deny(identity()+confirm(key,snap),/23514/);eq(await business(),before);eq(await proofState(),originalProof);
 await deny(identity(buyer)+register(key,snap),/42501/);await deny(identity(buyer)+read(key),/42501/);
 const prepared=parse(await adapter.exec(identity()+register(key,snap)));ok(schemas.BuyerSourceIntentLookupSchema.safeParse(prepared).success);eq(prepared.intent.terminal,null);eq(await business(),before);
 eq(parse(await adapter.exec(identity()+`select public.read_fulfillment_buyer_account_source_intent('${owner}','${randomUUID()}','${key}');`)).intent,null);
 eq(parse(await adapter.exec(identity()+`select public.list_fulfillment_buyer_account_source_intents('${owner}','${randomUUID()}',null);`)).items.length,0);
 const scopedProof=await proofState();await deny(identity()+`select public.abandon_fulfillment_buyer_account_source_intent('${owner}','${randomUUID()}','${key}','Wrong account boundary');`,/40400/);eq(await proofState(),scopedProof);
 eq(await scalar(`select count(*) from app_private.buyer_account_source_events where request_id='${key}';`),'0');eq(await scalar(`select count(*) from public.fulfillment_access_request_receipts where request_id='${key}';`),'0');
 const preparedProof=await proofState();deep(parse(await adapter.exec(identity()+register(key,snap))),prepared);eq(await proofState(),preparedProof);
 await deny(identity()+register(key,snap,{...input,fulfillment_location_id:warehouse}),/23505/);eq(await proofState(),preparedProof);
 const saved=parse(await adapter.exec(identity()+confirm(key,snap))),known=parse(await adapter.exec(identity()+read(key)));ok(schemas.BuyerSourceIntentLookupSchema.safeParse(known).success);eq(known.intent.terminal.status,'saved');deep(known.intent.terminal.result,saved);
 const committed=await proofState();eq(parse(await adapter.exec(identity()+confirm(key,snap))).replayed,true);eq(await proofState(),committed);await deny(identity()+abandon(key),/23514/);eq(await proofState(),committed);
 for(const sql of [`update app_private.buyer_account_source_intents set input=input where id='${prepared.intent.id}'`,`delete from app_private.buyer_account_source_intents where id='${prepared.intent.id}'`,
  `update app_private.buyer_account_source_intent_terminals set result=result where intent_id='${prepared.intent.id}'`,`delete from app_private.buyer_account_source_intent_terminals where intent_id='${prepared.intent.id}'`,
  `update public.bulk_buyer_audit set action=action where id='${prepared.intent.audit_id}'`])await deny(sql,/42501/);
 // Direct owner-level core entry cannot commit without the registered terminal;
 // role ACL above independently denies application callers before invocation.
 const changed={...input,fulfillment_location_id:warehouse},next=await context(),unbound=randomUUID(),prior=await business();
 await deny(`select app_private.apply_reviewed_buyer_account_source_core(${args(unbound,next,changed)});`,/42501/);
 // Authentication is still required for the private core even under the owner.
 await deny(`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';select app_private.apply_reviewed_buyer_account_source_core(${args(unbound,next,changed)});`,/23514/);eq(await business(),prior);
 const dropped=randomUUID();await adapter.exec(identity()+register(dropped,next,changed));const abandoned=parse(await adapter.exec(identity()+abandon(dropped)));ok(schemas.BuyerSourceIntentLookupSchema.safeParse(abandoned).success);eq(abandoned.intent.terminal.status,'abandoned');eq(await business(),prior);
 deep(parse(await adapter.exec(identity()+abandon(dropped))),abandoned);await deny(identity()+confirm(dropped,next,changed),/23514/);await deny(identity()+abandon(dropped,'Changed reason'),/23505/);eq(await business(),prior);
 // Registration is recoverable after current-context changes; confirmation is
 // not allowed to use that frozen context to overwrite the newer account.
 const stale=randomUUID();await adapter.exec(identity()+register(stale,next,changed));await adapter.exec(`update public.bulk_buyer_accounts set name='Fictional external context update' where id='${account}';`);
 eq(parse(await adapter.exec(identity()+register(stale,next,changed))).intent.request_id,stale);await deny(identity()+confirm(stale,next,changed),/40001/);await adapter.exec(identity()+abandon(stale));
 // Bounded closed-tab own-key discovery uses actual registered records.
 const fresh=await context();await adapter.exec(identity()+`do $$begin for n in 1..51 loop perform public.register_fulfillment_buyer_account_source_intent(${args('00000000-0000-4000-8000-000000000000',fresh,changed).replace("'00000000-0000-4000-8000-000000000000'",'gen_random_uuid()')});end loop;end$$;`);
 const page=parse(await adapter.exec(identity()+`select public.list_fulfillment_buyer_account_source_intents('${owner}','${account}',null);`));ok(schemas.BuyerSourceIntentListSchema.safeParse(page).success);eq(page.items.length,50);eq(page.next_cursor,page.items.at(-1).id);
 const rest=parse(await adapter.exec(identity()+`select public.list_fulfillment_buyer_account_source_intents('${owner}','${account}','${page.next_cursor}');`));ok(schemas.BuyerSourceIntentListSchema.safeParse(rest).success);eq(rest.items.length,5);eq(rest.next_cursor,null);eq(new Set([...page.items,...rest.items].map(x=>x.request_id)).size,55);
 const peer=randomUUID();await adapter.exec(`insert into auth.users(id,email,email_confirmed_at) values('${peer}','intent-peer@example.test',now());insert into public.profiles(id,email) values('${peer}','intent-peer@example.test');insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values('${owner}','${peer}','admin','active','tenant');`);
 eq(parse(await adapter.exec(identity(peer)+read(key))).intent,null);eq(parse(await adapter.exec(identity(peer)+`select public.list_fulfillment_buyer_account_source_intents('${owner}','${account}',null);`)).items.length,0);
 // Real production prepare action with a deliberately missing follow-up stays
 // uncertain; retry recovers one durable draft without touching the source.
 const actionKey=randomUUID(),actionContext=await context();let missing=true;const calls=[];
 const api=loadProduction('app/(fulfillment)/fulfillment/buyers/source/intent-actions.ts',{'@/lib/customer-portal/access-approval':{getCustomerApprovalSession:async()=>({user:{id:actor},client:{rpc:async(name)=>{
  calls.push(name);if(name==='read_fulfillment_buyer_account_source_intent'&&missing)return{data:null,error:null};try{return{data:parse(await adapter.exec(identity()+(name==='register_fulfillment_buyer_account_source_intent'?register(actionKey,actionContext,changed):read(actionKey)))),error:null};}catch(e){return{data:null,error:{code:e.code}};}
 }}})}});
 const form=new FormData();for(const[k,v]of Object.entries({ownerTenantId:owner,requestId:actionKey,input:JSON.stringify(changed),context:JSON.stringify(actionContext),reference:review.reference,accountChecked:'yes',sourceChecked:'yes',existingOrdersChecked:'yes',reviewed:'yes'}))form.set(k,v);
 const actionBefore=await business(),unknown=await api.prepareBuyerSourceIntentAction({},form);eq(unknown.uncertain,true);missing=false;const recovered=await api.prepareBuyerSourceIntentAction(unknown,form);eq(recovered.lookup?.intent?.request_id,actionKey);eq(await business(),actionBefore);eq(await scalar(`select count(*) from app_private.buyer_account_source_intents where request_id='${actionKey}';`),'1');eq(calls.length,4);
 // Deferred binding failures roll back both domain state and all new evidence.
 const rollbackKey=randomUUID(),rollbackContext=await context(),rollbackBusiness=await business(),rollbackProof=await proofState();
 await adapter.exec(`create function public.synthetic_source_intent_corruption() returns trigger language plpgsql as $$begin new.context=jsonb_set(new.context,'{account,id}',to_jsonb(gen_random_uuid()::text));return new;end$$;
  create trigger synthetic_source_intent_corruption before insert on app_private.buyer_account_source_intents for each row execute function public.synthetic_source_intent_corruption();`);
 await deny(identity()+register(rollbackKey,rollbackContext,changed),/23514/);eq(await business(),rollbackBusiness);eq(await proofState(),rollbackProof);
 await adapter.exec('drop trigger synthetic_source_intent_corruption on app_private.buyer_account_source_intents;drop function public.synthetic_source_intent_corruption();');
 await adapter.exec(identity()+register(rollbackKey,rollbackContext,changed));const beforeTerminal=await proofState();
 await adapter.exec(`create function public.synthetic_source_terminal_corruption() returns trigger language plpgsql as $$begin if new.status='saved' then new.result=jsonb_set(new.result,'{after_image,name}','"Corrupted synthetic terminal"');end if;return new;end$$;
  create trigger synthetic_source_terminal_corruption before insert on app_private.buyer_account_source_intent_terminals for each row execute function public.synthetic_source_terminal_corruption();`);
 await deny(identity()+confirm(rollbackKey,rollbackContext,changed),/23514/);eq(await business(),rollbackBusiness);eq(await proofState(),beforeTerminal);
 await adapter.exec('drop trigger synthetic_source_terminal_corruption on app_private.buyer_account_source_intent_terminals;drop function public.synthetic_source_terminal_corruption();');
 await adapter.exec(identity()+abandon(rollbackKey));
 if(adapter.withHeldSql&&adapter.spawnSql){
  const raceContext=await context(),raceKey=randomUUID();const both=await Promise.all([adapter.spawnSql(identity()+register(raceKey,raceContext,changed)).done,adapter.spawnSql(identity()+register(raceKey,raceContext,changed)).done]);for(const r of both)eq(r.status,0,r.stderr);deep(parse(both[0].stdout),parse(both[1].stdout));
  const race=await Promise.all([adapter.spawnSql(identity()+confirm(raceKey,raceContext,changed)).done,adapter.spawnSql(identity()+abandon(raceKey)).done]);eq(race.filter(x=>x.status===0).length,1);const terminal=parse(await adapter.exec(identity()+read(raceKey))).intent.terminal;ok(['saved','abandoned'].includes(terminal.status));eq(await scalar(`select count(*) from app_private.buyer_account_source_events where request_id='${raceKey}';`),terminal.status==='saved'?'1':'0');
  const knownBefore=await proofState();await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key}',0));`,async()=>{await deny(identity()+read(key),/40001/);});eq(await proofState(),knownBefore);
  for(const operation of ['fresh','replay','abandon','confirm','confirmed-replay']){
   const target=(await context()).account.fulfillment_location_id===warehouse?store:warehouse,waitKey=randomUUID(),waitContext=await context(target),waitInput={...input,fulfillment_location_id:target};
   if(operation!=='fresh')await adapter.exec(identity()+register(waitKey,waitContext,waitInput));
   if(operation==='confirmed-replay')await adapter.exec(identity()+confirm(waitKey,waitContext,waitInput));
   const beforeWait=await proofState();let pending;
   await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${waitKey}',0));`,async()=>{pending=adapter.spawnSql(identity()+(operation==='abandon'?abandon(waitKey):operation==='confirm'||operation==='confirmed-replay'?confirm(waitKey,waitContext,waitInput):register(waitKey,waitContext,waitInput)));let observed=false;for(let n=0;n<200;n++){observed=await scalar(`select exists(select 1 from pg_locks where locktype='advisory' and not granted and database=(select oid from pg_database where datname=current_database()));`)==='true';if(observed)break;await delay(20);}ok(observed,'Observe actual original-key waiting before revoking '+operation);await adapter.exec(`update public.tenant_members set status='disabled' where tenant_id='${owner}' and user_id='${actor}';`);});
   const denied=await pending.done;eq(denied.status,1);assert.match(denied.stderr,/42501/);checks++;eq(await proofState(),beforeWait);await adapter.exec(`update public.tenant_members set status='active' where tenant_id='${owner}' and user_id='${actor}';`);
  }
 }
 console.log(`Buyer source intents: ${checks} real draft/no-change/terminal/recovery/ACL/paging/rollback/application${adapter.spawnSql?'/race/revocation':''} assertions passed.`);return checks;
}
