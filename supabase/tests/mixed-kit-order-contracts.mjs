import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {catalogJson as q,prepareReviewedCatalog} from './reviewed-catalog-helper.mjs';

export async function runMixedKitOrderContracts(adapter,here,f,{onFixture}={}){
 const {owner,seller,buyer,outsider,account,otherAccount,lines,providerLines,store,warehouse,historicalRequest}=f;
 const claims=(who=buyer)=>`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${who}","role":"authenticated"}';`;
 const identity=`set role authenticated;${claims()}`,scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{')));
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const deny=async(sql,pattern)=>{const result=await adapter.spawnSql(sql).done;eq(result.status,1,result.stdout);assert.match(result.stderr,pattern);checks++;};
 const schemas=loadProduction('lib/customer-portal/mixed-kit-order-contracts.ts');
 const valid=(which,value)=>{const result=schemas[which].safeParse(value);ok(result.success,JSON.stringify(result.error));return value;};
 async function input(value=lines,which=account){let subtotal=0;for(const line of value)subtotal+=Number(await scalar(`select unit_price_cents from public.bulk_buyer_catalog where account_id='${which}' and variant_id='${line.variant_id}' and batch_id='${line.batch_id}';`))*line.quantity;
  const charges=parse(await adapter.exec(`select jsonb_build_object('shipping',shipping_cents,'tax',tax_basis_points) from public.bulk_buyer_accounts where id='${which}';`));
  return {lines:value,expected_total:subtotal+charges.shipping+Math.floor((subtotal*charges.tax+5000)/10000),notes:null,portal:'customer-test'};
 }
 const original=parse(await adapter.exec(`${identity}select public.read_customer_order_confirmation('${account}','${historicalRequest}');`));
 const oldInput=await input(lines.slice(0,3)),oldKey=randomUUID();
 await adapter.exec(`${identity}select public.register_customer_order_intent('${account}','${oldKey}',${q(oldInput)});`);
 const abi=await scalar(`select md5(pg_get_functiondef('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)'::regprocedure)||pg_get_functiondef('public.register_customer_order_intent(uuid,uuid,jsonb)'::regprocedure));`);
 await adapter.exec(readFileSync(join(here,'../proposed-mixed-kit-order-gateway.sql'),'utf8'));
 eq(await scalar(`select md5(pg_get_functiondef('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)'::regprocedure)||pg_get_functiondef('public.register_customer_order_intent(uuid,uuid,jsonb)'::regprocedure));`),abi);
 const state=()=>scalar(`select md5(jsonb_build_array(
  (select jsonb_agg(to_jsonb(x) order by id) from public.orders x),(select jsonb_agg(to_jsonb(x) order by order_id) from public.bulk_buyer_orders x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.order_inventory_reservations x),(select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_ledger x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_balances x),(select jsonb_agg(to_jsonb(x) order by id) from public.batches x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_audit x),(select jsonb_agg(to_jsonb(x) order by account_id,request_id) from app_private.customer_order_intents x),
  (select jsonb_agg(to_jsonb(x) order by account_id,request_id) from app_private.customer_order_intent_closures x),
  (select jsonb_agg(to_jsonb(x) order by account_id,request_id) from app_private.mixed_kit_order_intents x),
  (select jsonb_agg(to_jsonb(x) order by order_id) from app_private.mixed_kit_order_confirmations x),(select count(*) from public.payment_transactions),
  (select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_catalog x),(select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_accounts x),
  (select jsonb_agg(to_jsonb(x) order by account_id,user_id) from public.bulk_buyer_members x),
  (select jsonb_agg(to_jsonb(x) order by kind,subject_key) from app_private.buyer_setup_context_versions x),
  (select jsonb_agg(to_jsonb(x) order by order_id) from app_private.customer_order_confirmations x))::text);`);
 const reviewSql=(value,which=account)=>`select app_private.read_mixed_kit_order_review('${which}',${q(value)});`;
 const review=async(value)=>valid('MixedKitOrderReviewSchema',parse(await adapter.exec(claims()+reviewSql(value??await input()))));
 const registerSql=(key,value,which=account)=>`select app_private.register_mixed_kit_order_intent('${which}','${key}',${q(value)});`;
 const confirmSql=(key,which=account)=>`select app_private.confirm_mixed_kit_order('${which}','${key}');`;
 const readSql=key=>`select app_private.read_mixed_kit_order_request('${account}','${key}');`;
 const read=async key=>valid('MixedKitOrderRequestReadSchema',parse(await adapter.exec(claims()+readSql(key))));
 const confirm=async key=>valid('MixedKitOrderSubmittedSchema',parse(await adapter.exec(claims()+confirmSql(key))));
 const initial=await state();deep(parse(await adapter.exec(`${identity}select public.read_customer_order_confirmation('${account}','${historicalRequest}');`)),original);
 const oldC=original.confirmation;const oldReplay=parse(await adapter.exec(`${identity}select public.submit_bulk_buyer_order('${historicalRequest}','${account}',${q(oldC.payload.input_lines)},${oldC.payload.expected_total});`));eq(oldReplay.order_id,oldC.order_id);eq(oldReplay.replayed,true);eq(await state(),initial);
 await deny(`${identity}select public.submit_bulk_buyer_order('${oldKey}','${account}',${q(oldInput.lines)},${oldInput.expected_total});`,/23514/);eq(await state(),initial);
 await deny(claims()+registerSql(oldKey,await review()),/23505/);eq(await state(),initial);
 // Authentic application role: no-policy account keeps its existing path;
 // scoped accounts cannot bypass via old registration or direct confirmation.
 const ordinary=await input(lines.slice(0,3),otherAccount),ordinaryKey=randomUUID();
 await adapter.exec(`${identity}select public.register_customer_order_intent('${otherAccount}','${ordinaryKey}',${q(ordinary)});`);
 const ordinaryOrder=parse(await adapter.exec(`${identity}select public.submit_bulk_buyer_order('${ordinaryKey}','${otherAccount}',${q(ordinary.lines)},${ordinary.expected_total});`));
 await adapter.exec(`${identity}select public.cancel_bulk_buyer_order('${ordinaryOrder.order_id}',gen_random_uuid());`);
 const base=await state(),fourInput=await input();
 await deny(`${identity}select public.register_customer_order_intent('${account}',gen_random_uuid(),${q(fourInput)});`,/23514/);eq(await state(),base);
 for(const value of [fourInput,oldInput]){await deny(`${identity}select public.submit_bulk_buyer_order(gen_random_uuid(),'${account}',${q(value.lines)},${value.expected_total});`,/23514/);eq(await state(),base);}
 for(const value of [null,{}, {...fourInput,authority:true},{...fourInput,expected_total:fourInput.expected_total+1},{...fourInput,lines:[...lines,...lines]},{...fourInput,lines:[],expected_total:0}]){
  await deny(claims()+reviewSql(value),/22023|23514|40001/);eq(await state(),base);
 }
 const reviewed=await review(fourInput);eq(reviewed.policy_context.evaluation.qualifying_kits,4);deep(reviewed.items.map(it=>it.units_per_pack),[6,10,12,6]);
 for(const mutate of [v=>v.order_ready=true,v=>v.items[0].unit_price_cents++,v=>v.policy_context.record.policy.minimum_total_kits=4,v=>v.policy_context.current_context.actor_user_id=outsider]){
  const value=structuredClone(reviewed);mutate(value);await deny(claims()+registerSql(randomUUID(),value),/40001/);eq(await state(),base);
 }
 for(const who of [outsider,'cb100000-0000-4000-8000-000000000004']){await deny(claims(who)+reviewSql(fourInput),/42501/);await deny(claims(who)+readSql(randomUUID()),/42501/);}
 const key=randomUUID(),registered=valid('MixedKitOrderRequestReadSchema',parse(await adapter.exec(claims()+registerSql(key,reviewed))));eq(registered.request.base_intent.state,'prepared');eq(registered.request.confirmation,null);
 const preparedState=await state();deep(parse(await adapter.exec(claims()+registerSql(key,reviewed))),registered);eq(await state(),preparedState);
 await deny(claims()+registerSql(key,{...reviewed,order_ready:true}),/23505/);eq(await state(),preparedState);
 const unknown=await read(randomUUID());eq(unknown.request,null);eq(unknown.order_ready,false);eq(await state(),preparedState);
 const committed=await confirm(key),confirmation=committed.document.request.confirmation,order=confirmation.order_id;eq(committed.replayed,false);eq(confirmation.snapshot.hold_code_at_submission,'payment_review');eq(confirmation.snapshot.total_cents,fourInput.expected_total);
 eq(await scalar(`select sum(quantity) from public.order_inventory_reservations where order_id='${order}';`),'4');
 for(const line of lines)eq(await scalar(`select quantity_available from public.batches where id='${line.batch_id}';`),'29');
 const savedState=await state();const repeat=await confirm(key);eq(repeat.replayed,true);deep(repeat.document,committed.document);eq(await state(),savedState);
 deep(await read(key),committed.document);eq(await state(),savedState);
 const directReplay=parse(await adapter.exec(`${identity}select public.submit_bulk_buyer_order('${key}','${account}',${q(fourInput.lines)},${fourInput.expected_total});`));eq(directReplay.order_id,order);eq(directReplay.replayed,true);eq(await state(),savedState);
 await deny(`update app_private.mixed_kit_order_intents set review='{}' where account_id='${account}' and request_id='${key}';`,/42501/);
 await deny(`delete from app_private.mixed_kit_order_confirmations where order_id='${order}';`,/42501/);eq(await state(),savedState);
 const pendingKey=randomUUID(),pendingReview=await review();await adapter.exec(claims()+registerSql(pendingKey,pendingReview));
 const policyId=pendingReview.policy_context.record.policy.policy_id;
 await adapter.exec(`${claims(seller)}select app_private.revoke_mixed_kit_policy('${owner}','${account}','${policyId}','SYNTHETIC-ORDER-POLICY-WITHDRAWAL',gen_random_uuid());`);
 const revokedState=await state();deep((await confirm(key)).document,committed.document);eq(await state(),revokedState);
 await deny(claims()+confirmSql(pendingKey),/23514/);eq(await state(),revokedState);
 const policyReview={reference:'SYNTHETIC-ORDER-POLICY-REVIEW',account_source_checked:true,quantity_rule_checked:true,independent_price_terms_required:true};
 const refreshPolicy=async()=>{const ctx=parse(await adapter.exec(`${claims(seller)}select app_private.mixed_kit_policy_review_context('${owner}','${account}');`));await adapter.exec(`${claims(seller)}select app_private.confirm_mixed_kit_policy_review('${owner}','${account}',${q(ctx)},${q(policyReview)},gen_random_uuid());`);};
 await refreshPolicy();const freshPolicyState=await state();await deny(claims()+confirmSql(pendingKey),/40001/);eq(await state(),freshPolicyState);
 await adapter.exec(`${identity}select public.abandon_customer_order_intent('${account}','${pendingKey}');`);eq((await read(pendingKey)).request.base_intent.state,'abandoned');
 await deny(claims()+confirmSql(pendingKey),/23514|40001/);
 const cancelKey=randomUUID();await adapter.exec(`${identity}select public.cancel_bulk_buyer_order('${order}','${cancelKey}');select public.cancel_bulk_buyer_order('${order}','${cancelKey}');`);
 for(const line of lines)eq(await scalar(`select quantity_available from public.batches where id='${line.batch_id}';`),'30');deep((await read(key)).request.confirmation,confirmation);
 // A fresh one-kit order of each registered size uses the same atomic writer,
 // original-key confirmation/recovery and cancellation; no lifetime buy-in.
 for(const line of lines.slice(0,3)){
  const oneInput=await input([line]),oneReview=await review(oneInput),oneKey=randomUUID();
  eq(oneReview.policy_context.evaluation.qualifying_kits,1);eq(oneReview.policy_context.record.policy.minimum_total_kits,1);
  await adapter.exec(claims()+registerSql(oneKey,oneReview));
  eq(await scalar(`select quantity_available from public.batches where id='${line.batch_id}';`),'30');
  const oneSaved=await confirm(oneKey),oneOrder=oneSaved.document.request.confirmation.order_id;
  eq(await scalar(`select sum(quantity) from public.order_inventory_reservations where order_id='${oneOrder}';`),'1');
  eq(await scalar(`select quantity_available from public.batches where id='${line.batch_id}';`),'29');
  const oneState=await state();eq((await confirm(oneKey)).replayed,true);deep(await read(oneKey),oneSaved.document);eq(await state(),oneState);
  await adapter.exec(`${identity}select public.cancel_bulk_buyer_order('${oneOrder}',gen_random_uuid());`);
  eq(await scalar(`select quantity_available from public.batches where id='${line.batch_id}';`),'30');
 }
 const safeKey=randomUUID(),safeReview=await review();await adapter.exec(claims()+registerSql(safeKey,safeReview));
 for(const change of [
  `update public.batches set status='held' where id='${lines[0].batch_id}'`,
  `update public.bulk_buyer_members set active=false where account_id='${account}' and user_id='${buyer}'`,
  `update public.fulfillment_locations set status='held' where id='${store}'`,
  `update public.bulk_buyer_catalog set active=false where account_id='${account}' and variant_id='${lines[0].variant_id}'`
 ]){const before=await state();await adapter.withRolledBackSql(claims(seller)+change,async tx=>{await assert.rejects(tx(claims()+confirmSql(safeKey)),error=>['23514','42501','40001'].includes(error.code),change);checks++;});eq(await state(),before);}
 // The canonical reviewed catalog writer increments its version and appends
 // proof, even for unchanged terms. A raw same-value UPDATE is not that event.
 const sameTerms=parse(await adapter.exec(`select jsonb_build_object('unit_price_cents',unit_price_cents,'minimum_quantity',minimum_quantity,'quantity_increment',quantity_increment,'maximum_quantity',maximum_quantity,'price_tiers',price_tiers) from public.bulk_buyer_catalog where account_id='${account}' and variant_id='${lines[0].variant_id}';`));
 const catalogReview=await prepareReviewedCatalog(adapter,{identity:claims(seller),owner,account,variant:lines[0].variant_id,batch:lines[0].batch_id,terms:sameTerms,reference:'SYNTHETIC-VERSIONED-CATALOG-REVIEW'});
 const beforeCatalogReview=await state();await adapter.withRolledBackSql(claims(seller)+catalogReview.sql,async tx=>{await assert.rejects(tx(claims()+confirmSql(safeKey)),error=>error.code==='40001');checks++;});eq(await state(),beforeCatalogReview);
 for(const hold of [
  `select id from public.bulk_buyer_accounts where id='${account}' for update`,
  `select id from public.bulk_buyer_catalog where account_id='${account}' and variant_id='${lines[0].variant_id}' for update`,
  `select id from public.batches where id='${lines[0].batch_id}' for update`,
  `select id from public.fulfillment_stock_balances where batch_id='${lines[0].batch_id}' for update`,
  `select id from app_private.mixed_kit_policy_events where account_id='${account}' order by policy_version desc limit 1 for update`
 ]){const before=await state();await adapter.withHeldSql(hold,async()=>await deny(claims()+confirmSql(safeKey),/40001/));eq(await state(),before);}
 const racing=await Promise.all([1,2].map(()=>adapter.spawnSql(claims()+confirmSql(safeKey)).done));ok(racing.some(r=>r.status===0));ok(racing.every(r=>r.status===0||/40001/.test(r.stderr)));
 const raced=await confirm(safeKey);eq(raced.replayed,true);eq(await scalar(`select count(*) from app_private.mixed_kit_order_confirmations where account_id='${account}' and request_id='${safeKey}';`),'1');
 await adapter.exec(`${identity}select public.cancel_bulk_buyer_order('${raced.document.request.confirmation.order_id}',gen_random_uuid());`);
 // Competing original keys cannot both reserve25 of30 packages. The losing
 // prepared key remains intact; after a real cancellation it can retry once.
 const scarceInput=await input([{...lines[0],quantity:25}]),scarceReview=await review(scarceInput),scarceKeys=[randomUUID(),randomUUID()];
 for(const request of scarceKeys)await adapter.exec(claims()+registerSql(request,scarceReview));
 const outcomes=await Promise.all(scarceKeys.map(request=>adapter.spawnSql(claims()+confirmSql(request)).done));eq(outcomes.filter(r=>r.status===0).length,1);
 const winner=scarceKeys[outcomes.findIndex(r=>r.status===0)],loser=scarceKeys.find(k=>k!==winner),scarceSaved=await confirm(winner);const scarceState=await state();
 await deny(claims()+confirmSql(loser),/23514/);eq(await state(),scarceState);eq(await scalar(`select quantity_available from public.batches where id='${lines[0].batch_id}';`),'5');
 await adapter.exec(`${identity}select public.cancel_bulk_buyer_order('${scarceSaved.document.request.confirmation.order_id}',gen_random_uuid());`);
 const recovered=await confirm(loser);eq(recovered.replayed,false);await adapter.exec(`${identity}select public.cancel_bulk_buyer_order('${recovered.document.request.confirmation.order_id}',gen_random_uuid());`);
 // Provider-held packages follow the identical gateway and retain custody,
 // client warehouse workflow and a payment-review hold.
 await adapter.exec(`update public.bulk_buyer_accounts set fulfillment_location_id='${warehouse}' where id='${account}';`);await refreshPolicy();
 const providerReview=await review(await input(providerLines)),providerKey=randomUUID();await adapter.exec(claims()+registerSql(providerKey,providerReview));
 const providerSaved=await confirm(providerKey);eq(providerSaved.document.request.confirmation.snapshot.provider_id,f.provider);eq(providerSaved.document.request.confirmation.snapshot.workflow,'client_warehouse');eq(providerSaved.document.request.confirmation.snapshot.hold_code_at_submission,'payment_review');
 eq(await scalar(`select quantity_available from public.batches where id='${providerLines[0].batch_id}';`),'26');
 const finalState=await state();await confirm(providerKey);eq(await state(),finalState);
 const functions=['read_mixed_kit_order_review(uuid,jsonb)','validate_mixed_kit_order_intent(uuid,uuid)','check_mixed_kit_order_intent()',
  'check_mixed_kit_order_confirmation()','guard_mixed_kit_legacy_insert()','read_mixed_kit_order_request(uuid,uuid)','register_mixed_kit_order_intent(uuid,uuid,jsonb)','confirm_mixed_kit_order(uuid,uuid)'];
 for(const role of ['anon','authenticated','service_role']){
  for(const name of functions)eq(await scalar(`select has_function_privilege('${role}','app_private.${name}','EXECUTE');`),'false');
  for(const name of ['mixed_kit_order_intents','mixed_kit_order_confirmations'])for(const privilege of ['SELECT','INSERT','UPDATE','DELETE'])eq(await scalar(`select has_table_privilege('${role}','app_private.${name}','${privilege}');`),'false');
  await deny(`set role ${role};${claims()}${readSql(providerKey)}`,/42501/);
 }
 for(const name of functions){const flags=parse(await adapter.exec(`select jsonb_build_object('definer',prosecdef,'config',proconfig) from pg_proc where oid='app_private.${name}'::regprocedure;`));
  eq(flags.definer,name.startsWith('check_')||name.startsWith('guard_'));deep(flags.config,['search_path=""']);}
 for(const table of ['mixed_kit_order_intents','mixed_kit_order_confirmations'])eq(await scalar(`select relrowsecurity from pg_class where oid='app_private.${table}'::regclass;`),'true');
 eq(await scalar('select count(*) from public.payment_transactions;'),'0');
 console.log(`Mixed-kit order gateway: ${checks} genuine-upgrade/legacy-fence/request/replay/rollback/reservation/race/quality/custody/proof/ACL assertions passed. No hosted or customer UI activation.`);
 await onFixture?.({...f,providerReview,providerKey,refreshPolicy,input,state});
 return checks;
}
