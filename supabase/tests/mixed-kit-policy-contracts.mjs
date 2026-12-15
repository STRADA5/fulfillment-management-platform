import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {catalogJson as q,prepareReviewedCatalog} from './reviewed-catalog-helper.mjs';

export async function runMixedKitPolicyContracts(adapter,f,{onFixture}={}){
 const {owner,seller,buyer,outsider,account,store,provider,lines,providerLines}=f;
 const claims=(who=buyer)=>`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${who}","role":"authenticated"}';`;
 const parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const deny=async(sql,pattern)=>{const result=await adapter.spawnSql(sql).done;eq(result.status,1,result.stdout);assert.match(result.stderr,pattern);checks++;};
 const contextSql=`select app_private.mixed_kit_policy_review_context('${owner}','${account}');`;
 const readContext=async()=>parse(await adapter.exec(claims(seller)+contextSql));
 const review={reference:'SYNTHETIC-ONE-KIT-PER-ORDER',account_source_checked:true,quantity_rule_checked:true,independent_price_terms_required:true};
 const confirmSql=(context,request=randomUUID(),value=review)=>`select app_private.confirm_mixed_kit_policy_review('${owner}','${account}',${q(context)},${q(value)},'${request}');`;
 const revokeSql=(id,request=randomUUID(),reference='SYNTHETIC-POLICY-REVOCATION')=>`select app_private.revoke_mixed_kit_policy('${owner}','${account}','${id}','${reference}','${request}');`;
 const selectSql=(value=providerLines)=>`select app_private.read_buyer_mixed_kit_policy_context('${account}',${q(value)});`;
 const selectPolicy=async(value=providerLines)=>parse(await adapter.exec(claims()+selectSql(value)));
 const policyState=()=>scalar(`select md5(jsonb_build_array((select jsonb_agg(to_jsonb(x) order by policy_version) from app_private.mixed_kit_policy_events x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_audit x),
  (select jsonb_agg(to_jsonb(x) order by actor_user_id,request_id) from public.fulfillment_access_request_receipts x))::text);`);
 const businessState=()=>scalar(`select md5(jsonb_build_array(
  (select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_catalog x),(select jsonb_agg(to_jsonb(x) order by id) from public.batches x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_balances x),(select count(*) from public.fulfillment_stock_ledger),
  (select jsonb_agg(to_jsonb(x) order by id) from public.orders x),(select jsonb_agg(to_jsonb(x) order by id) from public.order_inventory_reservations x),
  (select jsonb_agg(to_jsonb(x) order by tenant_id) from app_private.organization_pricing_settings x),
  (select count(*) from public.payment_transactions),(select jsonb_agg(to_jsonb(x) order by kind,subject_key) from app_private.buyer_setup_context_versions x))::text);`);
 const {MixedKitBoundPolicySchema,evaluateBoundMixedKitPolicy}=loadProduction('lib/customer-portal/mixed-kit-policy-binding.ts');
 const verify=resolved=>{ok(MixedKitBoundPolicySchema.safeParse(resolved.record).success);deep(evaluateBoundMixedKitPolicy(resolved.record,resolved.current_context),resolved.evaluation);
  eq(resolved.order_ready,false);eq(resolved.read_only,true);eq(resolved.evaluation.order_ready,false);};
 const functions=['mixed_kit_policy_review_context(uuid,uuid)','confirm_mixed_kit_policy_review(uuid,uuid,jsonb,jsonb,uuid)',
  'revoke_mixed_kit_policy(uuid,uuid,uuid,text,uuid)','read_buyer_mixed_kit_policy_context(uuid,jsonb)','check_mixed_kit_policy_event()'];
 for(const role of ['anon','authenticated','service_role']){
  for(const signature of functions)eq(await scalar(`select has_function_privilege('${role}','app_private.${signature}','EXECUTE');`),'false');
  for(const privilege of ['SELECT','INSERT','UPDATE','DELETE'])eq(await scalar(`select has_table_privilege('${role}','app_private.mixed_kit_policy_events','${privilege}');`),'false');
  await deny(`set role ${role};${claims(seller)}${contextSql}`,/42501/);
 }
 const initial=await policyState(),business=await businessState();await deny(claims()+selectSql(),/current_review_required/);eq(await policyState(),initial);
 const context=await readContext();eq(context.previous_policy_id,null);eq(context.previous_policy_version,'0');eq(context.reviewing_actor_id,seller);
 eq(context.binding.context.account_id,account);eq(context.binding.dependencies.source_context.provider_id,provider);eq(await policyState(),initial);
 for(const actor of [buyer,outsider,'cb100000-0000-4000-8000-000000000004']){
  await deny(claims(actor)+contextSql,/42501/);await deny(claims(actor)+confirmSql(context),/42501/);
 }
 await deny(`set request.jwt.claim.role='service_role';set request.jwt.claims='{"sub":"${seller}","role":"service_role"}';${contextSql}`,/42501/);
 for(const value of [null,{}, {...review,reference:''},{...review,account_source_checked:false},{...review,minimum_total_kits:1}])await deny(claims(seller)+confirmSql(context,randomUUID(),value),/22023/);
 await deny(claims(seller)+confirmSql({...context,approved:true}),/40001/);eq(await policyState(),initial);
 const key=randomUUID(),saveSql=confirmSql(context,key),saved=parse(await adapter.exec(claims(seller)+saveSql));eq(saved.policy_version,'1');eq(saved.replayed,false);eq(saved.order_ready,false);
 const firstState=await policyState(),replayed=parse(await adapter.exec(claims(seller)+saveSql));deep(replayed,{...saved,replayed:true});eq(await policyState(),firstState);
 await deny(claims(seller)+confirmSql(context,key,{...review,reference:'CHANGED-REVIEW'}),/23505/);eq(await policyState(),firstState);eq(await businessState(),business);
 await deny(claims(seller)+revokeSql(saved.policy_event_id,key),/23505/);eq(await policyState(),firstState);
 const resolved=await selectPolicy();verify(resolved);eq(resolved.record.policy.policy_id,saved.policy_event_id);eq(resolved.evaluation.status,'minimum_met');eq(resolved.evaluation.qualifying_kits,4);
 const one=await selectPolicy(providerLines.map(line=>({...line,quantity:1})));verify(one);eq(one.evaluation.status,'minimum_met');eq(one.evaluation.minimum_total_kits,1);eq(one.evaluation.additional_kits_needed,0);eq(await businessState(),business);eq(await policyState(),firstState);
 await deny(`update app_private.mixed_kit_policy_events set decision='revoked' where id='${saved.policy_event_id}';`,/42501/);
 await deny(`delete from app_private.mixed_kit_policy_events where id='${saved.policy_event_id}';`,/42501/);eq(await policyState(),firstState);
 for(const invalid of ['audit','history']){const forgedId=randomUUID(),gap=invalid==='history'?2:1;
  await deny(`with attempted_audit as(insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
   values('${owner}','${seller}','mixed_kit_policy_${invalid==='audit'?'revoked':'reviewed'}','${forgedId}',clock_timestamp()) returning id,created_at)
   insert into app_private.mixed_kit_policy_events select '${forgedId}',owner_tenant_id,account_id,source_location_id,policy_version+${gap},x.id,decision,
   actor_user_id,gen_random_uuid(),a.id,binding,review,result||jsonb_build_object('policy_event_id','${forgedId}','policy_version',(policy_version+${gap})::text),a.created_at
   from app_private.mixed_kit_policy_events x cross join attempted_audit a where x.id='${saved.policy_event_id}';`,/23514/);eq(await policyState(),firstState);
 }
 for(const hold of [
  `select id from app_private.mixed_kit_policy_events where id='${saved.policy_event_id}' for update`,
  `select id from public.bulk_buyer_accounts where id='${account}' for update`,
  `select version from app_private.buyer_setup_context_versions where kind='fulfillment_provider_accounts' and subject_key='${provider}' for update`
 ]){await adapter.withHeldSql(hold,async()=>await deny(claims()+selectSql(),/40001/));eq(await policyState(),firstState);}
 await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${seller}:${key}',0));`,async()=>await deny(claims(seller)+saveSql,/40001/));eq(await policyState(),firstState);
 await adapter.withRolledBackSql(`update public.tenant_members set status='disabled' where tenant_id='${owner}' and user_id='${seller}';`,async tx=>{
  await assert.rejects(tx(claims(seller)+saveSql),error=>error.code==='42501');checks++;
 });eq(await policyState(),firstState);
 // Full provider generation binding, even with unchanged account/location.
 await adapter.exec(`update public.fulfillment_provider_accounts set status=status where id='${provider}';`);
 await deny(claims()+selectSql(),/current_review_required/);
 const oldReplay=parse(await adapter.exec(claims(seller)+saveSql));deep(oldReplay,{...saved,replayed:true});eq(await policyState(),firstState);
 const fresh=await readContext();deep(fresh.binding.context,context.binding.context);ok(fresh.binding.dependencies.source_context.versions.provider!==context.binding.dependencies.source_context.versions.provider);
 await deny(claims(seller)+confirmSql(context),/40001/);
 const raceKey1=randomUUID(),raceKey2=randomUUID();const races=await Promise.all([raceKey1,raceKey2].map(request=>adapter.spawnSql(claims(seller)+confirmSql(fresh,request)).done));
 eq(races.filter(result=>result.status===0).length,1);eq(races.filter(result=>result.status===1&&/40001/.test(result.stderr)).length,1);
 const second=await selectPolicy();verify(second);eq(second.record.policy.policy_version,'2');eq(await scalar('select count(*) from app_private.mixed_kit_policy_events;'),'2');
 const review2=second.record.policy.policy_id;const revokeKey=randomUUID(),revocationSql=revokeSql(review2,revokeKey);
 await deny(claims()+revocationSql,/42501/);await deny(claims(seller)+revokeSql(saved.policy_event_id),/40001/);
 // A safety hold cannot prevent staff from withdrawing a policy. Roll back this
 // test's hold and withdrawal together; no synthetic unhold/release occurs.
 await adapter.withRolledBackSql(`update public.fulfillment_locations set status='held' where id='${f.warehouse}';`,async tx=>{
  const results=await tx(claims(seller)+revokeSql(review2));const withdrawn=(Array.isArray(results)?results:[results]).flatMap(result=>result.rows??[]).find(row=>row.revoke_mixed_kit_policy)?.revoke_mixed_kit_policy;
  eq(withdrawn?.status,'mixed_kit_policy_revocation_saved');
 });
 const withdrawn=parse(await adapter.exec(claims(seller)+revocationSql));eq(withdrawn.policy_version,'3');eq(withdrawn.order_ready,false);
 const revokedState=await policyState();deep(parse(await adapter.exec(claims(seller)+revocationSql)),{...withdrawn,replayed:true});eq(await policyState(),revokedState);
 await deny(claims()+selectSql(),/current_review_required/);deep(parse(await adapter.exec(claims(seller)+saveSql)),{...saved,replayed:true});await deny(claims()+selectSql(),/current_review_required/);
 const afterRevocation=await readContext();eq(afterRevocation.previous_policy_id,withdrawn.policy_event_id);const fourth=parse(await adapter.exec(claims(seller)+confirmSql(afterRevocation)));eq(fourth.policy_version,'4');verify(await selectPolicy());
 // A source move must not inherit an older review or a global tenant default.
 await adapter.exec(`update public.bulk_buyer_accounts set fulfillment_location_id='${store}' where id='${account}';`);
 await deny(claims()+selectSql(lines),/current_review_required/);
 const ownContext=await readContext();eq(ownContext.binding.dependencies.source_context.provider_id,null);
 const fifth=parse(await adapter.exec(claims(seller)+confirmSql(ownContext)));eq(fifth.policy_version,'5');const mixed=await selectPolicy(lines);verify(mixed);
 deep(mixed.current_context.catalog.map(item=>item.units_per_pack),[6,10,12,6]);eq(mixed.evaluation.qualifying_kits,4);
 const three=await selectPolicy(lines.slice(0,3));verify(three);eq(three.evaluation.status,'minimum_met');
 for(const line of lines.slice(0,3)){const singleKit=await selectPolicy([line]);verify(singleKit);eq(singleKit.evaluation.status,'minimum_met');eq(singleKit.evaluation.qualifying_kits,1);}
 await deny(claims()+selectSql([]),/22023/);
 await deny(claims()+selectSql([{...lines[0],quantity:26}]),/stock_unavailable/);
 await deny(claims()+selectSql([{variant_id:f.five.variant_id,batch_id:f.five.batch_id,quantity:5}]),/terms_review_required/);
 // Read the bound policy across a real canonical local reservation. Reading a
 // policy never reserves again, marks paid or releases a payment-review hold.
 const reservationKey=randomUUID(),reservationLines=[{...lines[0],quantity:20}];
 const total=Number(await scalar(`select unit_price_cents*20 from public.bulk_buyer_catalog where account_id='${account}' and variant_id='${lines[0].variant_id}';`));
 const buyerIdentity=`set role authenticated;${claims()}`;
 await adapter.exec(`${buyerIdentity}select public.register_customer_order_intent('${account}','${reservationKey}',${q({lines:reservationLines,expected_total:total,notes:null,portal:'customer-test'})});`);
 const order=parse(await adapter.exec(`${buyerIdentity}select public.submit_bulk_buyer_order('${reservationKey}','${account}',${q(reservationLines)},${total});`)).order_id;
 const reservedBusiness=await businessState(),reservedPolicy=await policyState();verify(await selectPolicy([{...lines[0],quantity:4}]));verify(await selectPolicy([{...lines[0],quantity:4}]));
 await deny(claims()+selectSql([{...lines[0],quantity:11}]),/stock_unavailable/);eq(await businessState(),reservedBusiness);eq(await policyState(),reservedPolicy);
 eq(await scalar(`select quantity_available from public.batches where id='${lines[0].batch_id}';`),'10');
 eq(await scalar(`select quantity from public.order_inventory_reservations where order_id='${order}';`),'20');
 eq(await scalar(`select hold_code from public.fulfillment_linked_orders where retail_order_id='${order}';`),'payment_review');
 const cancelKey=randomUUID();await adapter.exec(`${buyerIdentity}select public.cancel_bulk_buyer_order('${order}','${cancelKey}');`);
 await adapter.exec(`${buyerIdentity}select public.cancel_bulk_buyer_order('${order}','${cancelKey}');`);
 eq(await scalar(`select quantity_available from public.batches where id='${lines[0].batch_id}';`),'30');
 // Explicit second synthetic account and reviewed assignments: a current
 // same-business catalog must not inherit another account's policy.
 const otherAccount=randomUUID();
 await adapter.exec(`insert into public.bulk_buyer_accounts select (jsonb_populate_record(null::public.bulk_buyer_accounts,to_jsonb(a)||jsonb_build_object('id','${otherAccount}','name','Synthetic independent policy account'))).* from public.bulk_buyer_accounts a where id='${account}';
  insert into public.bulk_buyer_members(account_id,user_id,active) values('${otherAccount}','${buyer}',true);`);
 const sellerIdentity=`set role authenticated;${claims(seller)}`;
 for(const line of lines){const terms=parse(await adapter.exec(`select jsonb_build_object('unit_price_cents',unit_price_cents,'minimum_quantity',minimum_quantity,'quantity_increment',quantity_increment,'maximum_quantity',maximum_quantity,'price_tiers',price_tiers) from public.bulk_buyer_catalog where account_id='${account}' and variant_id='${line.variant_id}';`));
  const prepared=await prepareReviewedCatalog(adapter,{identity:sellerIdentity,owner,account:otherAccount,variant:line.variant_id,batch:line.batch_id,terms,reference:'SYNTHETIC-OTHER-POLICY-ACCOUNT'});await adapter.exec(sellerIdentity+prepared.sql);
 }
 const otherRead=`select app_private.read_buyer_mixed_kit_account_context('${otherAccount}',${q(lines)});`;
 eq(parse(await adapter.exec(claims()+otherRead)).context.account_id,otherAccount);
 await deny(claims()+`select app_private.read_buyer_mixed_kit_policy_context('${otherAccount}',${q(lines)});`,/current_review_required/);
 verify(await selectPolicy(lines));
 const flags=parse(await adapter.exec(`select jsonb_build_object('rls',relrowsecurity) from pg_class where oid='app_private.mixed_kit_policy_events'::regclass;`));eq(flags.rls,true);
 for(const signature of functions){const flag=parse(await adapter.exec(`select jsonb_build_object('definer',prosecdef,'config',proconfig) from pg_proc where oid='app_private.${signature}'::regprocedure;`));eq(flag.definer,false);deep(flag.config,['search_path=""']);}
 eq(await scalar(`select count(*) from public.bulk_buyer_audit where action in('mixed_kit_policy_reviewed','mixed_kit_policy_revoked');`),'5');
 eq(await scalar('select count(*) from app_private.mixed_kit_policy_events;'),'5');
 console.log(`Mixed-kit reviewed policy binding: ${checks} staff/scope/replay/history/revocation/generation/race/ACL/registered-package assertions passed; no checkout activation.`);
 if(onFixture)await onFixture({...f,otherAccount,historicalRequest:reservationKey,historicalOrder:order});
 return checks;
}
