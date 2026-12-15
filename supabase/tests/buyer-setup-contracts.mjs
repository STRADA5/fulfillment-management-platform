import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
export async function runBuyerSetupContracts(adapter,here){
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',store='cb400000-0000-4000-8000-000000000001',warehouse='cb400000-0000-4000-8000-000000000002',provider='cb900000-0000-4000-8000-000000000001';
 await adapter.exec(`update public.tenants set status='active' where id='${owner}';`);
 const identity=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const q=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`,scalar=async sql=>(await adapter.exec(sql)).trim(),parse=s=>JSON.parse(s.split('\n').find(v=>v.startsWith('{')));
 const input={name:'Fictional guarded account',email:'setup@example.test',line1:'3 Fictional St',line2:'',city:'Reno',region:'NV',postal_code:'89501',country:'US',currency:'USD',shipping_cents:0,tax_basis_points:0,pricing_tier:'tier_2',fulfillment_location_id:store};
 // The retired legacy routine is no longer authenticated-executable. Its
 // original defensive post-wait contract is still rehearsed as fixture owner
 // with explicit actor claims; this grants nothing to an application caller.
 const legacyIdentity=identity.replace('set role authenticated;','');
 const sql=(key,value=input)=>legacyIdentity+`select public.configure_bulk_buyer_account('${owner}',${q(value)},'${key}');`;
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_accounts x),(select jsonb_agg(to_jsonb(x) order by id) from public.customers x),(select jsonb_agg(to_jsonb(x) order by id) from public.customer_addresses x),(select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_audit x),(select jsonb_agg(to_jsonb(x) order by actor_user_id,request_id) from public.fulfillment_access_request_receipts x));`);
 const business=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by account_id,user_id) from public.bulk_buyer_members x),(select count(*) from public.orders),(select count(*) from public.order_inventory_reservations),(select count(*) from public.payment_transactions),(select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_balances x));`);
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const beforeBusiness=await business(),key=randomUUID(),first=parse(await adapter.exec(sql(key))),after=await state();ok(first.account_id);eq(parse(await adapter.exec(sql(key))).account_id,first.account_id);eq(await state(),after);eq(await business(),beforeBusiness);
 for(const priorKey of [null,key]){
  const request=priorKey??randomUUID(),marker='setup_wait_'+randomUUID().replaceAll('-',''),before=await state();let pending;
  await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${request}',0));`,async()=>{
   pending=adapter.spawnSql(`/*${marker}*/`+sql(request));let waiting=false;
   for(let i=0;i<200;i++){if(await scalar(`select exists(select 1 from pg_stat_activity where query like '/*${marker}*/%' and wait_event_type='Lock' and wait_event='advisory');`)==='true'){waiting=true;break;}await delay(10);}
   ok(waiting,'Observe the actual account request-key wait before revoking authority.');
   await adapter.exec(`update public.tenant_members set status='disabled' where tenant_id='${owner}' and user_id='${actor}';`);
  });
  const out=await pending.done;eq(out.status,1);assert.match(out.stderr,/42501/);checks++;eq(await state(),before);
  await adapter.exec(`update public.tenant_members set status='active' where tenant_id='${owner}' and user_id='${actor}';`);
 }
 // Source eligibility must also be rechecked after a request-key wait.
 await adapter.exec(`update public.fulfillment_provider_accounts set status='active' where id='${provider}';`);
 const sourceKey=randomUUID(),sourceInput={...input,fulfillment_location_id:warehouse},marker='setup_source_'+randomUUID().replaceAll('-',''),beforeSource=await state();let pending;
 await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${sourceKey}',0));`,async()=>{
  pending=adapter.spawnSql(`/*${marker}*/`+sql(sourceKey,sourceInput));let waiting=false;
  for(let i=0;i<200;i++){if(await scalar(`select exists(select 1 from pg_stat_activity where query like '/*${marker}*/%' and wait_event_type='Lock' and wait_event='advisory');`)==='true'){waiting=true;break;}await delay(10);}
  ok(waiting);await adapter.exec(`update public.fulfillment_provider_accounts set status='suspended' where id='${provider}';`);
 });
 const denied=await pending.done;eq(denied.status,1);assert.match(denied.stderr,/23514|42501/);checks++;eq(await state(),beforeSource);
 const calls=[],invalidations=[],client={rpc:async(name,args)=>{calls.push(name);if(name==='configure_bulk_buyer_account')return{data:parse(await adapter.exec(identity+`select public.configure_bulk_buyer_account('${args.p_tenant}',${q(args.p_input)},'${args.p_request}');`)),error:null};if(name==='read_bulk_buyer_management')return{data:parse(await adapter.exec(identity+`select public.read_bulk_buyer_management('${args.p_tenant}');`)),error:null};throw Error('Unexpected setup RPC');}};
 const actions=loadProduction('app/(fulfillment)/fulfillment/buyers/actions.ts',{'@/lib/customer-portal/data':{getCustomerPortalSession:async()=>({client,user:{id:actor}})},'next/cache':{revalidatePath:p=>invalidations.push(p)},'next/navigation':{redirect:p=>{throw Error('redirect:'+p);}}});
 const form=new FormData();for(const[k,v]of Object.entries({tenantId:owner,requestId:randomUUID(),name:'Fictional actual-action account',email:'action-setup@example.test',line1:input.line1,line2:'',city:input.city,region:'NV',postalCode:'89501',shipping:'0.00',taxPercent:'0.00',pricingTier:'tier_2',locationId:store}))form.set(k,v);
 await assert.rejects(actions.configureBuyerAccountAction(form),e=>{assert.match(e.message,/^redirect:/);const u=new URL(e.message.slice(9),'https://fictional.example.test');eq(u.searchParams.get('notice'),null);eq(u.searchParams.get('error'),'setup-unverified');return true;});checks++;
 eq(calls.join(','),'');eq(invalidations.join(','),'');eq(await business(),beforeBusiness);
 console.log(`Buyer setup safeguards: ${checks} actual idempotency/observed-advisory-revocation/source-recheck/no-write/application-result assertions passed.`);return checks;
}
