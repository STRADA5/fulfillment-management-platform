import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {prepareReviewedCatalog,catalogJson as q} from './reviewed-catalog-helper.mjs';
import {syntheticMixedKitSpecification} from './helpers/mixed-kit-long-specifications.mjs';

export async function runMixedKitContextContracts(adapter,here,{onFixture,longSpecifications=false}={}){
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',seller='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',outsider='cb100000-0000-4000-8000-000000000003';
 const store='cb400000-0000-4000-8000-000000000001',warehouse='cb400000-0000-4000-8000-000000000002',provider='cb900000-0000-4000-8000-000000000001',membership=randomUUID();
 const claims=(who=buyer)=>`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${who}","role":"authenticated"}';`;
 const sellerIdentity=`set role authenticated;${claims(seller)}`;
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{')));
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 await adapter.exec(`update public.tenants set status='active' where id in('${owner}','cb200000-0000-4000-8000-000000000002');
  update public.fulfillment_provider_accounts set status='active' where id='${provider}';
  update app_private.organization_pricing_settings set mode='organization_tier' where tenant_id='${owner}';
  update public.bulk_buyer_accounts set fulfillment_location_id='${store}',shipping_cents=0,tax_basis_points=0,pricing_tier='tier_2' where tenant_id='${owner}';
  insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by) values('${membership}','${owner}','${seller}','client_owner','${seller}');
  insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by) values('${store}','client','${membership}','manager','${seller}');
  update public.fulfillment_provider_members set role='provider_manager' where provider_id='${provider}' and user_id='${seller}';
  insert into public.fulfillment_location_assignments(location_id,membership_scope,provider_membership_id,role,created_by)
   select '${warehouse}','provider',id,'manager','${seller}' from public.fulfillment_provider_members where provider_id='${provider}' and user_id='${seller}';`);
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`),families=[],publishedSpecifications={};
 for(const [index,oldTerms]of [[0,false],[1,false],[2,true]]){
  const specification=longSpecifications?syntheticMixedKitSpecification(index):null;
  const draft=parse(await adapter.exec(`${sellerIdentity}select public.create_fulfillment_product_draft('${owner}',${q({name:`Synthetic context kit ${index}`,slug:`synthetic-context-kit-${index}`,family_code:`CTXKIT${index}`,classification:'cosmetic',requires_age_gate:false,packs:[1,6,10,12].map(size=>({units_per_pack:size,price_cents:size*100})),...(specification?{specification}:{})})},gen_random_uuid());`));
  const packs=[];
  for(const pack of draft.variants){
   const terms={tier_2:{unit_price_cents:1000+pack.units_per_pack,minimum_quantity:oldTerms?5:1,quantity_increment:oldTerms?5:1,maximum_quantity:25},tier_3:null};
   const snapshot=parse(await adapter.exec(`${sellerIdentity}select public.read_fulfillment_pack_tier_price_review('${owner}','${pack.variant_id}');`));
   const event=parse(await adapter.exec(`${sellerIdentity}select public.approve_fulfillment_pack_tier_price('${owner}','${pack.variant_id}',${q(snapshot)},${q(terms)},
    '{"reference":"SYNTHETIC-CONTEXT-PRICES","notes":"Fictional exact package terms","identity_checked":true,"prices_checked":true,"package_rules_checked":true}',gen_random_uuid());`));
   packs.push({...pack,terms:terms.tier_2,price_event_id:event.price_event_id});
  }
  const publication=parse(await adapter.exec(`${sellerIdentity}select public.read_fulfillment_product_publication('${owner}','${draft.product_id}');`));
  const published=parse(await adapter.exec(`${sellerIdentity}select public.mark_fulfillment_product_catalog_ready('${owner}','${draft.product_id}',${q(publication)},
   ${q({reference:'SYNTHETIC-CONTEXT-PUBLICATION',notes:'Fictional independent source and price review',identity_checked:true,prices_checked:true,compliance_checked:true,...(specification?{specification_checked:true,specification_visibility:'customer'}:{})})},gen_random_uuid());`));
  if(specification){deep(publication.specification,specification);eq(published.specification_visibility,'customer');for(const pack of packs)publishedSpecifications[pack.variant_id]={text:specification.text,publication_event_id:published.publication_event_id};}
  families.push(packs);
 }
 async function receive(pack,location=store,custodian=null){
  const reference=`CTX-${randomUUID()}`;
  const receipt=parse(await adapter.exec(`${sellerIdentity}select public.receive_fulfillment_product_packages('${owner}',${custodian?`'${custodian}'`:'null'},'${location}',${q({variant_id:pack.variant_id,receiving_reference:reference,supplier_lot_number:reference,package_count:30,manufactured_at:'2025-01-01',expires_at:'2099-12-31'})},gen_random_uuid());`));
  const stamp=await scalar(`select updated_at::text from public.batches where id='${receipt.batch_id}';`);
  await adapter.exec(`${sellerIdentity}select public.review_fulfillment_package_quality('${owner}',${custodian?`'${custodian}'`:'null'},'${location}','${receipt.receipt_id}','${stamp}',
   '{"decision":"release","package_count":30,"inspection_reference":"SYNTHETIC-CONTEXT-QUALITY","review_notes":"Fictional whole-package review","identity_checked":true,"condition_checked":true,"expiry_checked":true}',gen_random_uuid());`);
  const prepared=await prepareReviewedCatalog(adapter,{identity:sellerIdentity,owner,account,variant:pack.variant_id,batch:receipt.batch_id,terms:{...pack.terms,price_tiers:[]}});
  await adapter.exec(sellerIdentity+prepared.sql);return {...pack,...receipt};
 }
 const packs=[];for(const size of [6,10,12,1])packs.push(await receive(families[0].find(pack=>pack.units_per_pack===size)));
 const other=await receive(families[1].find(pack=>pack.units_per_pack===6)),five=await receive(families[2].find(pack=>pack.units_per_pack===6));
 const selected=[...packs.filter(pack=>pack.units_per_pack!==1),other],lines=selected.map(pack=>({variant_id:pack.variant_id,batch_id:pack.batch_id,quantity:1}));
 const readSql=(value=lines,which=account)=>`select app_private.read_buyer_mixed_kit_account_context('${which}',${q(value)});`;
 const read=async(value=lines,who=buyer)=>parse(await adapter.exec(claims(who)+readSql(value)));
 const state=()=>scalar(`select md5(jsonb_build_array(
  (select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_catalog x),(select jsonb_agg(to_jsonb(x) order by id) from public.batches x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_balances x),(select count(*) from public.fulfillment_stock_ledger),
  (select jsonb_agg(to_jsonb(x) order by id) from public.orders x),(select jsonb_agg(to_jsonb(x) order by id) from public.order_inventory_reservations x),
  (select count(*) from public.bulk_buyer_audit),(select count(*) from app_private.customer_order_intents),(select count(*) from public.payment_transactions),
  (select jsonb_agg(to_jsonb(x) order by kind,subject_key) from app_private.buyer_setup_context_versions x))::text);`);
 const {MixedKitAccountContextSchema:schema}=loadProduction('lib/customer-portal/mixed-kit-context-contracts.ts');
 const {evaluateMixedKitMinimum:evaluate}=loadProduction('lib/customer-portal/mixed-kit-minimum.ts');
 const before=await state(),resolved=await read();ok(schema.safeParse(resolved).success,JSON.stringify(schema.safeParse(resolved).error));eq(resolved.order_ready,false);eq(resolved.read_only,true);eq(resolved.actor_user_id,buyer);eq(resolved.account_id,account);deep(resolved.lines,lines);
 deep(resolved.catalog.map(item=>item.units_per_pack),[6,10,12,6]);eq(resolved.dependencies.source_context.provider_id,null);eq(await state(),before);
 const policy={...resolved.context,policy_id:randomUUID(),policy_version:'1',kind:'mixed_kit_minimum_v1',minimum_total_kits:1,additional_kit_increment:1,eligible_pack_sizes:[6,10,12]};
 const verdict=evaluate(policy,resolved.context,resolved.catalog,resolved.lines);eq(verdict.status,'minimum_met');eq(verdict.qualifying_kits,4);eq(verdict.order_ready,false);
 const three=await read(lines.slice(0,3));eq(evaluate(policy,three.context,three.catalog,three.lines).status,'minimum_met');eq(await state(),before);
 for(const role of ['anon','authenticated','service_role']){eq(await scalar(`select has_function_privilege('${role}','app_private.read_buyer_mixed_kit_account_context(uuid,jsonb)','EXECUTE');`),'false');await deny(`set role ${role};${claims()}${readSql()}`,/42501/);}
 await deny(claims(outsider)+readSql(),/42501/);await deny(claims('cb100000-0000-4000-8000-000000000004')+readSql(),/42501/);await deny(claims()+readSql(lines,randomUUID()),/42501/);
 await deny(`set request.jwt.claim.role='service_role';set request.jwt.claims='{"sub":"${buyer}","role":"service_role"}';${readSql()}`,/42501/);
 for(const value of [[],{},null,[...lines,...lines],[{...lines[0],units_per_pack:6}],[{...lines[0],quantity:0}],[{...lines[0],quantity:'4'}],[{...lines[0],quantity:1.1}]])await deny(claims()+readSql(value),/22023/);
 await deny(claims()+readSql([{variant_id:packs[3].variant_id,batch_id:packs[3].batch_id,quantity:4}]),/package_unavailable/);
 await deny(claims()+readSql([{variant_id:five.variant_id,batch_id:five.batch_id,quantity:5}]),/terms_review_required/);
 await deny(claims()+readSql([{...lines[0],quantity:26}]),/stock_unavailable/);
 await deny(claims()+readSql([{...lines[0],batch_id:randomUUID()}]),/catalog_unavailable/);eq(await state(),before);
 // Reserve through the unchanged canonical public transaction, not a forged
 // balance adjustment. The reader cannot consume those twenty packages again.
 const reservationKey=randomUUID(),reservationLines=[{...lines[0],quantity:20}],reservationTotal=selected[0].terms.unit_price_cents*20;
 const buyerIdentity=`set role authenticated;${claims()}`;
 await adapter.exec(`${buyerIdentity}select public.register_customer_order_intent('${account}','${reservationKey}',${q({lines:reservationLines,expected_total:reservationTotal,notes:null,portal:'customer-test'})});`);
 const reservedOrder=parse(await adapter.exec(`${buyerIdentity}select public.submit_bulk_buyer_order('${reservationKey}','${account}',${q(reservationLines)},${reservationTotal});`)).order_id;
 const reservedState=await state();await deny(claims()+readSql([{...lines[0],quantity:11}]),/stock_unavailable/);eq(await state(),reservedState);
 await read([{...lines[0],quantity:4}]);await read([{...lines[0],quantity:4}]);eq(await state(),reservedState);
 eq(await scalar(`select quantity_available from public.batches where id='${lines[0].batch_id}';`),'10');
 eq(await scalar(`select quantity from public.order_inventory_reservations where order_id='${reservedOrder}';`),'20');
 eq(await scalar(`select hold_code from public.fulfillment_linked_orders where retail_order_id='${reservedOrder}';`),'payment_review');
 await adapter.exec(`${buyerIdentity}select public.cancel_bulk_buyer_order('${reservedOrder}',gen_random_uuid());`);
 eq(await scalar(`select quantity_available from public.batches where id='${lines[0].batch_id}';`),'30');
 // Same-value changes and zero-valued genuine generations remain attributable.
 await adapter.exec(`update public.bulk_buyer_accounts set name=name where id='${account}';`);const changed=await read();ok(changed.context.account_version!==resolved.context.account_version);eq(evaluate(policy,changed.context,changed.catalog,changed.lines).status,'unavailable');
 await adapter.exec(`update app_private.buyer_setup_context_versions set version=0 where (kind='bulk_buyer_accounts' and subject_key='${account}') or (kind='fulfillment_locations' and subject_key='${store}');`);
 const zero=await read();eq(zero.context.account_version,'0');eq(zero.context.source_version,'0');ok(schema.safeParse(zero).success);eq(evaluate({...policy,...zero.context},zero.context,zero.catalog,zero.lines).status,'minimum_met');
 if(adapter.withHeldSql){
  for(const hold of [`select id from public.bulk_buyer_accounts where id='${account}' for update`,
   `select id from public.tenants where id='${owner}' for update`,
   `select account_id from public.bulk_buyer_members where account_id='${account}' and user_id='${buyer}' for update`,
   `select tenant_id from public.bulk_buyer_portals where tenant_id='${owner}' for update`,
   `select tenant_id from app_private.organization_pricing_settings where tenant_id='${owner}' for update`,
   `select id from public.fulfillment_locations where id='${store}' for update`,
   `select id from public.bulk_buyer_catalog where account_id='${account}' and variant_id='${lines[0].variant_id}' for update`,
   `select id from public.product_variants where id='${lines[0].variant_id}' for update`,
   `select id from public.batches where id='${lines[0].batch_id}' for update`,
   `select id from public.fulfillment_stock_balances where batch_id='${lines[0].batch_id}' for update`,
   `select version from app_private.buyer_setup_context_versions where kind='bulk_buyer_accounts' and subject_key='${account}' for update`]){
   const snapshot=await state();await adapter.withHeldSql(hold,async()=>await deny(claims()+readSql(),/40001/));eq(await state(),snapshot);
  }
 }
 // Genuine safety changes are rolled back as a test transaction, not cleared
 // through an unauthorized unhold/release path.
 for(const [change,pattern]of [
  [`update public.bulk_buyer_members set active=false where account_id='${account}' and user_id='${buyer}'`,/42501/],
  [`update public.tenants set status='suspended' where id='${owner}'`,/23514/],
  [`update public.fulfillment_locations set status='held' where id='${store}'`,/23514/],
  [`update public.batches set status='held' where id='${lines[0].batch_id}'`,/23514/],
  [`update public.bulk_buyer_catalog set active=false where account_id='${account}' and variant_id='${lines[0].variant_id}'`,/23514/]
 ]){const snapshot=await state();await adapter.withRolledBackSql(change,async tx=>{
   await assert.rejects(tx(claims()+readSql()),error=>pattern.test(error.code));checks++;
  });eq(await state(),snapshot);}
 // Prove provider custody using a real receipt, not a balance moved by hand.
 await adapter.exec(`update public.bulk_buyer_accounts set fulfillment_location_id='${warehouse}' where id='${account}';`);
 const heldPack=await receive(families[1].find(pack=>pack.units_per_pack===10),warehouse,provider),providerLines=[{variant_id:heldPack.variant_id,batch_id:heldPack.batch_id,quantity:4}];
 const providerBefore=await state(),providerContext=await read(providerLines);ok(schema.safeParse(providerContext).success);eq(providerContext.dependencies.source_context.provider_id,provider);eq(providerContext.catalog[0].source_location_id,warehouse);eq(await state(),providerBefore);
 if(adapter.withHeldSql)for(const hold of [
  `select id from public.fulfillment_provider_accounts where id='${provider}' for update`,
  `select id from public.tenants where id='cb200000-0000-4000-8000-000000000002' for update`,
  `select provider_id from public.fulfillment_provider_services where provider_id='${provider}' and service_key='fulfillment' for update`,
  `select id from public.fulfillment_client_relationships where provider_id='${provider}' and client_tenant_id='${owner}' for update`,
  `select relationship_id from public.fulfillment_client_services where relationship_id='cb900000-0000-4000-8000-000000000002' and service_key='fulfillment' for update`,
  `select version from app_private.buyer_setup_context_versions where kind='fulfillment_provider_accounts' and subject_key='${provider}' for update`
 ]){await adapter.withHeldSql(hold,async()=>await deny(claims()+readSql(providerLines),/40001/));eq(await state(),providerBefore);}
 for(const [change,pattern]of [
  [`update public.fulfillment_provider_accounts set status='suspended' where id='${provider}'`,/23514/],
  [`update public.fulfillment_provider_services set status='disabled' where provider_id='${provider}' and service_key='fulfillment'`,/23514|42501/],
  [`update public.fulfillment_client_relationships set status='revoked' where provider_id='${provider}' and client_tenant_id='${owner}'`,/23514|42501/]
 ]){await adapter.withRolledBackSql(change,async tx=>{await assert.rejects(tx(claims()+readSql(providerLines)),error=>pattern.test(error.code));checks++;});eq(await state(),providerBefore);}
 // Provider dependency changes must remain visible even when the account and
 // location generations themselves are unchanged. Future policy binding must
 // bind the entire document, not only the five-field partial-evaluator context.
 await adapter.exec(`update public.fulfillment_provider_accounts set status=status where id='${provider}';`);
 const changedProvider=await read(providerLines);deep(changedProvider.context,providerContext.context);ok(changedProvider.dependencies.source_context.versions.provider!==providerContext.dependencies.source_context.versions.provider);ok(schema.safeParse(changedProvider).success);
 const flags=parse(await adapter.exec(`select jsonb_build_object('definer',prosecdef,'volatile',provolatile,'config',proconfig) from pg_proc where oid='app_private.read_buyer_mixed_kit_account_context(uuid,jsonb)'::regprocedure;`));eq(flags.definer,false);eq(flags.volatile,'v');deep(flags.config,['search_path=""']);
 console.log(`Mixed-kit authoritative context: ${checks} real account/source/package/terms/stock/ACL/generation/lock/no-write assertions passed. No policy activation or new checkout gateway; canonical reservation fixture only.`);
 if(onFixture)await onFixture({owner,seller,buyer,outsider,account,store,warehouse,provider,lines,providerLines,five,syntheticReceive:receive,syntheticPack:selected[0],longSpecifications:longSpecifications?publishedSpecifications:null});
 return checks;
}
