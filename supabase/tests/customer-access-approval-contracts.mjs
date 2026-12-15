import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {loadProduction} from '../../tests/helpers/load-production.mjs';

export async function runCustomerAccessApprovalContracts(adapter,here){
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',seller='cb100000-0000-4000-8000-000000000001',applicant='cb100000-0000-4000-8000-000000000003',unverified='cb100000-0000-4000-8000-000000000004',peer=randomUUID();
 await adapter.exec(`update public.tenants set status='active' where id='${owner}';insert into auth.users(id,email,email_confirmed_at) values('${peer}','peer-approval@example.test',now());
  insert into public.profiles(id,email) values('${peer}','peer-approval@example.test');insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values('${owner}','${peer}','admin','active','tenant');`);
 const identity=(actor=seller)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 // manage_bulk_buyer is already an internal, non-executable legacy helper.
 // Preserve that ACL; exercise its defensive member branch only as the local
 // fixture owner with the same authenticated claims, not via a new grant.
 const internalIdentity=()=>identity().replace('set role authenticated;','');
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=text=>JSON.parse(text.split('\n').find(line=>line.startsWith('{'))),q=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`;
 let checks=0;const eq=(...args)=>{assert.equal(...args);checks++;},deep=(...args)=>{assert.deepEqual(...args);checks++;},ok=(...args)=>{assert.ok(...args);checks++;},deny=async(sql,re)=>{const out=await adapter.spawnSql(sql).done;eq(out.status,1,out.stdout);assert.match(out.stderr,re);checks++;};
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}' limit 1;`);
 await adapter.exec(identity(applicant)+`select public.request_bulk_buyer_access('customer-test','Fictional Approval Applicant');`);
 const access=await scalar(`select id from public.bulk_buyer_access_requests where tenant_id='${owner}' and user_id='${applicant}';`);
 const review={reference:'Fictional explicit review',identity_checked:true,account_checked:true,scope_checked:true};
 const snapshot=async(actor=seller)=>parse(await adapter.exec(identity(actor)+`select public.read_fulfillment_customer_access_review('${owner}','${access}','${account}');`));
 const confirm=(key,snap,attestation=review)=>`select public.confirm_fulfillment_customer_access('${owner}','${access}','${account}',${q(snap)},${q(attestation)},'${key}');`;
 const read=key=>`select public.read_fulfillment_customer_access_approval('${owner}','${access}','${key}');`;
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(m) order by account_id,user_id) from public.bulk_buyer_members m),
  (select jsonb_agg(to_jsonb(r) order by id) from public.bulk_buyer_access_requests r),(select jsonb_agg(to_jsonb(a) order by id) from public.bulk_buyer_audit a),
  (select jsonb_agg(to_jsonb(e) order by id) from app_private.customer_access_approval_events e),(select jsonb_agg(to_jsonb(r) order by actor_user_id,request_id) from public.fulfillment_access_request_receipts r));`);
 const businessState=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(m) order by id) from public.tenant_members m),
  (select jsonb_agg(to_jsonb(m) order by tenant_id,user_id) from public.bulk_warehouse_members m),(select jsonb_agg(to_jsonb(m) order by id) from public.fulfillment_provider_members m),
  (select jsonb_agg(to_jsonb(b) order by id) from public.batches b),(select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b),
  (select jsonb_agg(to_jsonb(o) order by id) from public.orders o),(select count(*) from public.order_inventory_reservations),(select count(*) from public.payment_transactions));`);
 const baselineBusiness=await businessState(),before=await state(),initial=await snapshot();eq(await state(),before);eq(initial.applicant_user_id,applicant);eq(initial.reviewing_actor_id,seller);eq(initial.review_version,'0');eq(initial.account.id,account);eq(initial.status,'pending');
 for(const role of ['anon','authenticated','service_role']){
  eq(await scalar(`select has_function_privilege('${role}','public.approve_bulk_buyer_access_request(uuid,uuid)','EXECUTE');`),'false');
  for(const signature of ['read_fulfillment_customer_access_review(uuid,uuid,uuid)','confirm_fulfillment_customer_access(uuid,uuid,uuid,jsonb,jsonb,uuid)','read_fulfillment_customer_access_approval(uuid,uuid,uuid)'])eq(await scalar(`select has_function_privilege('${role}','public.${signature}','EXECUTE');`),role==='authenticated'?'true':'false');
  for(const privilege of ['SELECT','INSERT','UPDATE','DELETE'])eq(await scalar(`select has_table_privilege('${role}','app_private.customer_access_approval_events','${privilege}');`),'false');
 }
 for(const actor of [applicant,unverified])await deny(identity(actor)+`select public.read_fulfillment_customer_access_review('${owner}','${access}','${account}');`,/42501/);
 await deny(identity()+`select public.approve_bulk_buyer_access_request('${access}','${account}');`,/42501/);
 await deny(identity()+`select public.manage_bulk_buyer('${owner}','member','{"account_id":"${account}","email":"outsider@example.test","active":true}');`,/42501/);
 await deny(internalIdentity()+`select public.manage_bulk_buyer('${owner}','member','{"account_id":"${account}","email":"outsider@example.test","active":true}');`,/23514/);eq(await state(),before);
 for(const value of [null,{}, {...review,identity_checked:false},{...review,scope_checked:'true'},{...review,reference:'  unreviewed '},{...review,grant_staff:true}]){await deny(identity()+confirm(randomUUID(),initial,value),/22023/);eq(await state(),before);}
 for(const snap of [{...initial,applicant_user_id:seller},{...initial,review_version:0},{...initial,extra:true},{...initial,account:{...initial.account,shipping_cents:1}}]){await deny(identity()+confirm(randomUUID(),snap),/40001/);eq(await state(),before);}
 await adapter.exec(`update public.bulk_buyer_access_requests set requested_name='Temporary Name' where id='${access}';update public.bulk_buyer_access_requests set requested_name='Fictional Approval Applicant' where id='${access}';`);
 eq((await snapshot()).review_version,'2');const afterAba=await state();await deny(identity()+confirm(randomUUID(),initial),/40001/);eq(await state(),afterAba);
 await deny(`update public.bulk_buyer_access_requests set user_id='${seller}' where id='${access}';`,/42501/);
 await deny(`update public.bulk_buyer_access_requests set review_version=0 where id='${access}';`,/42501/);
 const fresh=await snapshot(),preLock=await state();
 for(const held of [`select id from public.bulk_buyer_access_requests where id='${access}' for update`,`select id from public.bulk_buyer_accounts where id='${account}' for update`,`select id from auth.users where id='${applicant}' for update`])await adapter.withHeldSql(held,async()=>{await deny(identity()+confirm(randomUUID(),fresh),/40001/);await deny(identity()+`select public.read_fulfillment_customer_access_review('${owner}','${access}','${account}');`,/40001/);});
 eq(await state(),preLock);
 const failKey=randomUUID();await adapter.exec(`create function public.synthetic_fail_approval_receipt() returns trigger language plpgsql as $$begin if new.request_id='${failKey}'::uuid then raise exception 'synthetic_approval_late_failure';end if;return new;end$$;
  create trigger synthetic_fail_approval_receipt before insert on public.fulfillment_access_request_receipts for each row execute function public.synthetic_fail_approval_receipt();`);
 await deny(identity()+confirm(failKey,fresh),/synthetic_approval_late_failure/);eq(await state(),preLock);
 await adapter.exec('drop trigger synthetic_fail_approval_receipt on public.fulfillment_access_request_receipts;drop function public.synthetic_fail_approval_receipt();');
 // Same key really blocks and returns the original receipt without regranting.
 const key=randomUUID(),pair=await Promise.all([adapter.spawnSql(identity()+confirm(key,fresh)).done,adapter.spawnSql(identity()+confirm(key,fresh)).done]);
 for(const out of pair)eq(out.status,0,out.stderr);const results=pair.map(out=>parse(out.stdout));eq(results.filter(r=>r.replayed).length,1);eq(results.filter(r=>!r.replayed).length,1);
 const result=results.find(r=>!r.replayed);eq(result.status,'customer_access_approved');eq(result.applicant_user_id,applicant);eq(result.account_id,account);eq(result.actor_user_id,seller);eq(result.review_version_before,'2');eq(result.review_version_after,'3');deep(result.snapshot,fresh);deep(result.review,review);
 for(const name of ['staff_access_changed','inventory_changed','pricing_changed','payment_changed'])eq(result[name],false);eq(result.historical,true);eq(await businessState(),baselineBusiness);
 const savedState=await state(),saved=parse(await adapter.exec(identity()+read(key)));eq(saved.read_only,true);deep(saved.event.result,result);eq(saved.event.audit_id,result.audit_id);eq(saved.event.applicant_user_id,applicant);eq(await state(),savedState);
 eq(parse(await adapter.exec(identity(peer)+read(key))).event,null);eq(await state(),savedState);
 await deny(identity()+confirm(key,{...fresh,requested_name:'Different intent'}),/23505/);eq(await state(),savedState);
 for(const sql of [`update app_private.customer_access_approval_events set review='{}' where id='${result.approval_event_id}'`,`delete from public.bulk_buyer_audit where id='${result.audit_id}'`,`update public.fulfillment_access_request_receipts set result='{}' where actor_user_id='${seller}' and request_id='${key}'`]){await deny(sql,/42501/);eq(await state(),savedState);}
 // Revocation stays available. A historical retry must not activate it again.
 await adapter.exec(internalIdentity()+`select public.manage_bulk_buyer('${owner}','member','{"account_id":"${account}","email":"outsider@example.test","active":false}');`);
 const revokedState=await state();eq(parse(await adapter.exec(identity()+confirm(key,fresh))).replayed,true);eq(await state(),revokedState);eq(await scalar(`select active from public.bulk_buyer_members where account_id='${account}' and user_id='${applicant}';`),'false');
 await adapter.exec(identity(applicant)+`select public.request_bulk_buyer_access('customer-test','Fictional Approval Applicant');`);const renewed=await snapshot();eq(renewed.review_version,'4');
 // Two reviewed actors cannot grant twice for one pending generation.
 const otherSnapshot=await snapshot(peer),attempts=await Promise.all([adapter.spawnSql(identity()+confirm(randomUUID(),renewed)).done,adapter.spawnSql(identity(peer)+confirm(randomUUID(),otherSnapshot)).done]);
 eq(attempts.filter(r=>r.status===0).length,1);eq(attempts.filter(r=>r.status===1&&/40001|23514/.test(r.stderr)).length,1);
 eq(await scalar(`select count(*) from app_private.customer_access_approval_events where access_request_id='${access}';`),'2');
 // Advisory-lock observation proves revocation committed while confirmation
 // was waiting, rather than relying on a guessed startup sleep.
 await adapter.exec(internalIdentity()+`select public.manage_bulk_buyer('${owner}','member','{"account_id":"${account}","email":"outsider@example.test","active":false}');`);
 await adapter.exec(identity(applicant)+`select public.request_bulk_buyer_access('customer-test','Fictional Approval Applicant');`);const finalSnapshot=await snapshot(),blockedKey=randomUUID(),marker='approval_wait_'+randomUUID().replaceAll('-','');let contender;
 const unchanged=await state();await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${seller}:${blockedKey}',0));`,async()=>{
  contender=adapter.spawnSql(`/*${marker}*/`+identity()+confirm(blockedKey,finalSnapshot));let observed=false;
  for(let n=0;n<200;n++){if(await scalar(`select exists(select 1 from pg_stat_activity where query like '/*${marker}*/%' and wait_event_type='Lock' and wait_event='advisory');`)==='true'){observed=true;break;}await delay(10);}
  ok(observed,'The confirmation must actually be waiting on the request key.');
  await adapter.exec(`update public.tenant_members set status='disabled' where tenant_id='${owner}' and user_id='${seller}';`);
 });
 const denied=await contender.done;eq(denied.status,1);assert.match(denied.stderr,/42501/);checks++;eq(await state(),unchanged);
 await deny(identity()+read(key),/42501/);await deny(identity()+confirm(key,fresh),/42501/);
 await adapter.exec(`update public.tenant_members set status='active' where tenant_id='${owner}' and user_id='${seller}';`);
 eq(await businessState(),baselineBusiness);
 // Real transport/result/proof bridge, including generations unsafe as JS
 // numbers. Fixture identities live only in this disposable database.
 const highApplicant=randomUUID(),highAccess=randomUUID(),highKey=randomUUID(),highVersion='9007199254740993';
 await adapter.exec(`insert into auth.users(id,email,email_confirmed_at) values('${highApplicant}','high-version@example.test',now());
  insert into public.bulk_buyer_access_requests(id,tenant_id,user_id,email,requested_name,status,review_version)
  values('${highAccess}','${owner}','${highApplicant}','high-version@example.test','Fictional large-generation applicant','pending',${highVersion});`);
 const highSnapshot=parse(await adapter.exec(identity()+`select public.read_fulfillment_customer_access_review('${owner}','${highAccess}','${account}');`));
 const contracts=loadProduction('lib/customer-portal/access-approval-contracts.ts');
 ok(contracts.CustomerAccessReviewSchema.safeParse(highSnapshot).success);eq(highSnapshot.review_version,highVersion);
 const form=new FormData();for(const[k,v]of Object.entries({ownerTenantId:owner,accessId:highAccess,accountId:account,requestId:highKey,snapshot:JSON.stringify(highSnapshot),reference:'Fictional large-generation review',identityChecked:'yes',accountChecked:'yes',scopeChecked:'yes',reviewed:'yes'}))form.set(k,v);
 const calls=[],invalidations=[],client={rpc:async(name,args)=>{
  calls.push(name);let sql;
  if(name==='confirm_fulfillment_customer_access')sql=`select public.confirm_fulfillment_customer_access('${args.p_owner}','${args.p_access}','${args.p_account}',${q(args.p_snapshot)},${q(args.p_review)},'${args.p_request}');`;
  else if(name==='read_fulfillment_customer_access_approval')sql=`select public.read_fulfillment_customer_access_approval('${args.p_owner}','${args.p_access}','${args.p_request}');`;
  else throw Error('Unexpected approval RPC');
  return{data:parse(await adapter.exec(identity()+sql)),error:null};
 }};
 const {confirmCustomerAccessAction}=loadProduction('app/(fulfillment)/fulfillment/buyers/access/actions.ts',{
  '@/lib/customer-portal/access-approval':{getCustomerApprovalSession:async()=>({client,user:{id:seller}})},'next/cache':{revalidatePath:p=>invalidations.push(p)},
 });
 const highResult=await confirmCustomerAccessAction({},form);ok(highResult.saved);eq(highResult.saved.review_version_before,highVersion);eq(highResult.saved.review_version_after,'9007199254740994');
 deep(calls,['confirm_fulfillment_customer_access','read_fulfillment_customer_access_approval']);deep(invalidations,['/fulfillment/buyers','/fulfillment/buyers/access','/order']);
 const highProof=await client.rpc('read_fulfillment_customer_access_approval',{p_owner:owner,p_access:highAccess,p_request:highKey});
 eq(highProof.data.event.review_version_before,highVersion);ok(contracts.CustomerAccessLookupSchema.safeParse(highProof.data).success);
 eq(await businessState(),baselineBusiness);
 console.log(`Customer access approval foundation: ${checks} actual ACL/review/version/ABA/atomic-audit/receipt/replay/revocation/busy/competing-key/application-scope assertions passed.`);
 return checks;
}
