import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export async function runSharedStockCheckoutContracts(adapter,here,browserOptions,{providerInspection=false,privatePilotOffers=false,sandboxAcceptance}={}) {
  const owner="cb200000-0000-4000-8000-000000000001";
  const seller="cb100000-0000-4000-8000-000000000001";
  const buyer="cb100000-0000-4000-8000-000000000002";
  const outsider="cb100000-0000-4000-8000-000000000003";
  const provider="cb900000-0000-4000-8000-000000000001";
  const store=providerInspection?"cb400000-0000-4000-8000-000000000002":"cb400000-0000-4000-8000-000000000001";
  const otherWarehouse="cb400000-0000-4000-8000-000000000003";
  const custody=providerInspection?`'${provider}'`:'null';
  const member=randomUUID();
  const providerManager=randomUUID(), inspectorMember=randomUUID();
  const lit=v=>`'${String(v).replaceAll("'","''")}'`;
  const json=v=>`${lit(JSON.stringify(v))}::jsonb`;
  const identity=(id,role)=>`${role?`set local role ${role};`:''}set local request.jwt.claim.role='authenticated';set local request.jwt.claims='{"sub":"${id}","role":"authenticated"}';`;
  const sql=(query,id,role)=>`begin;${id?identity(id,role):''}${query}commit;`;
  const exec=async (query,id,role)=>(await adapter.exec(sql(query,id,role))).trim();
  const read=async (...args)=>JSON.parse(await exec(...args));
  let checks=0;
  const eq=(...args)=>{assert.equal(...args);checks++;};
  const deep=(...args)=>{assert.deepEqual(...args);checks++;};
  const deny=async(query,pattern,id=buyer,role)=>{
    const result=await adapter.spawnSql(sql(query,id,role)).done;
    eq(result.status,1);assert.match(result.stderr,pattern);checks++;
  };
  await adapter.exec(await readFile(join(here,'../proposed-shared-stock-request-discovery.sql'),'utf8'));
  await adapter.exec(await readFile(join(here,'../proposed-shared-stock-packing-trace.sql'),'utf8'));
  await adapter.exec(await readFile(join(here,'../proposed-shared-stock-payment-release.sql'),'utf8'));
  await adapter.exec(await readFile(join(here,'../proposed-shared-stock-live-payment.sql'),'utf8'));
  const seed=await readFile(join(here,'customer-ordering.sql'),'utf8');
  const start=seed.indexOf('insert into auth.users'),end=seed.indexOf('create temporary table buyer_refs');
  assert.ok(start>0&&end>start);
  const providerStart=seed.indexOf("insert into public.tenants(id,name,slug,support_email) values('cb200000-0000-4000-8000-000000000002'");
  const providerEnd=seed.indexOf('insert into public.fulfillment_client_entitlements(client_tenant_id,status,activated_by)',providerStart);
  assert.ok(providerStart>end&&providerEnd>providerStart);
  await exec(seed.slice(start,end)+seed.slice(providerStart,providerEnd)+`
    update public.tenants set status='active' where id='${owner}';
    update public.tenants set status='active' where id='cb200000-0000-4000-8000-000000000002';
    update app_private.organization_pricing_settings set mode='organization_tier' where tenant_id='${owner}';
    insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by) values('${owner}','${seller}');
    insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by) values('${member}','${owner}','${seller}','client_owner','${seller}');`);
  let delegate, grantKey, delegation;
  if(providerInspection){
    await exec(`insert into public.fulfillment_provider_members(id,provider_id,user_id,role,created_by) values
      ('${providerManager}','${provider}','${seller}','provider_manager','${seller}'),
      ('${inspectorMember}','${provider}','${outsider}','warehouse_staff','${seller}');
      insert into public.fulfillment_locations(id,provider_id,kind,code,name,timezone,address_id,created_by) values
      ('${store}','${provider}','warehouse','INSPECT-1','Fictional assigned warehouse','America/Chicago','cb300000-0000-4000-8000-000000000001','${seller}'),
      ('${otherWarehouse}','${provider}','warehouse','INSPECT-2','Fictional other warehouse','America/Chicago','cb300000-0000-4000-8000-000000000001','${seller}');`);
    const locationAssignment=(id,role)=>read(`select public.set_fulfillment_location_assignment('${store}','provider','${id}',
      '${role}','active',null,'${randomUUID()}');`,seller,'authenticated');
    await locationAssignment(providerManager,'manager');
    const inspectorAssignment=await locationAssignment(inspectorMember,'viewer');
    grantKey=randomUUID();
    delegate=(enabled=true,version=null,key=grantKey)=>`select public.set_shared_stock_inspection_delegation(
      '${owner}','${inspectorAssignment.assignment_id}',${enabled},${version},'${key}');`;
    await deny(delegate(),/42501: shared_stock_inspection_owner_required/,outsider,'authenticated');
    await adapter.withRolledBackSql(`update public.fulfillment_client_members set status='disabled' where id='${member}';`,async query=>{
      await query(identity(seller,'authenticated'));
      await assert.rejects(query(delegate()),{code:'42501',message:'shared_stock_inspection_owner_required'});checks++;
    });
    await adapter.withRolledBackSql(`update public.fulfillment_location_assignments set role='manager' where id='${inspectorAssignment.assignment_id}';`,async query=>{
      await query(identity(seller,'authenticated'));
      await assert.rejects(query(delegate()),{code:'22023',message:'shared_stock_inspection_delegation_invalid'});checks++;
    });
    delegation=await read(delegate(),seller,'authenticated');
    eq(delegation.location_id,store);eq(delegation.membership_id,inspectorMember);eq(delegation.version,1);
    deep(await read(delegate(),seller,'authenticated'),delegation);
    await deny(delegate(false,1),/23505: fulfillment_request_conflict/,seller,'authenticated');
    eq(await exec(`select count(*) from public.fulfillment_access_audit where subject_id='${delegation.delegation_id}';`),'1');
    const allowed=(stockOwner,warehouse,custodian=provider)=>exec(`select (app_private.lock_shared_stock_inspection_delegation(
      '${stockOwner}','${custodian}','${warehouse}')).id is not null;`,outsider);
    eq(await allowed(owner,store),'true');eq(await allowed(owner,otherWarehouse),'false');
    eq(await allowed('cb200000-0000-4000-8000-000000000002',store),'false');
    eq(await allowed(owner,store,randomUUID()),'false');
    eq(await exec(`select app_private.has_fulfillment_client_capability('${outsider}','${owner}','client.stock.adjust');`),'false');
    eq(await exec(`select app_private.can_work_fulfillment_location('${outsider}','${store}',array['manager','operator']);`),'false');
    eq(await exec(`select app_private.can_work_fulfillment_location('${outsider}','${store}',array['manager','receiver']);`),'false');
  }else{
    await exec(`insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by)
      values('${store}','client','${member}','manager','${seller}');`);
  }
  await exec(`select public.request_bulk_buyer_access('customer-test','Synthetic assembly buyer');`,buyer,'authenticated');
  const access=await exec(`select id from public.bulk_buyer_access_requests where user_id='${buyer}';`);
  const accountData={name:'Synthetic assembly account',email:'buyer@example.test',line1:'2 Test St',line2:'',city:'Reno',region:'NV',postal_code:'89501',shipping_cents:500,tax_basis_points:privatePilotOffers?0:750,pricing_tier:'tier_2',fulfillment_location_id:store};
  const accountContext=await read(`select public.read_fulfillment_buyer_account_setup_context('${owner}','${store}');`,seller,'authenticated');
  const accountArgs=`'${owner}',${json(accountData)},${json(accountContext)},${json({reference:'Synthetic assembly account',address_checked:true,terms_checked:true,source_checked:true})},'${randomUUID()}'`;
  await exec(`select public.register_fulfillment_buyer_setup_intent(${accountArgs});`,seller,'authenticated');
  const {account_id:account}=await read(`select public.confirm_fulfillment_buyer_account_setup(${accountArgs});`,seller,'authenticated');
  await exec(`select public.confirm_fulfillment_customer_access('${owner}','${access}','${account}',public.read_fulfillment_customer_access_review('${owner}','${access}','${account}'),
    ${json({reference:'Synthetic assembly access',identity_checked:true,account_checked:true,scope_checked:true})},gen_random_uuid());`,seller,'authenticated');

  const product=async (suffix)=>{
    const draft=await read(`select public.create_fulfillment_product_draft('${owner}',${json({name:`Fictional assembly ${suffix}`,slug:`fictional-assembly-${suffix.toLowerCase()}`,family_code:`ASSEMBLY${suffix}`,classification:'cosmetic',requires_age_gate:false,packs:[1,6,10,12].map(size=>({units_per_pack:size,price_cents:size*100}))})},gen_random_uuid());`,seller,'authenticated');
    for(const pack of draft.variants){
      const v=pack.variant_id;
      await exec(`select public.approve_fulfillment_pack_tier_price('${owner}','${v}',public.read_fulfillment_pack_tier_price_review('${owner}','${v}'),
        ${json({tier_2:{unit_price_cents:1000+pack.units_per_pack,minimum_quantity:1,quantity_increment:1,maximum_quantity:privatePilotOffers?1:25},tier_3:null})},
        ${json({reference:'Synthetic assembly price',notes:'Fictional distinct package price',identity_checked:true,prices_checked:true,package_rules_checked:true})},gen_random_uuid());`,seller,'authenticated');
    }
    await exec(`select public.mark_fulfillment_product_catalog_ready('${owner}','${draft.product_id}',public.read_fulfillment_product_publication('${owner}','${draft.product_id}'),
      ${json({reference:'Synthetic assembly publication',notes:'Fictional published package',identity_checked:true,prices_checked:true,compliance_checked:true})},gen_random_uuid());`,seller,'authenticated');
    return {id:draft.product_id,variants:Object.fromEntries(draft.variants.map(v=>[v.units_per_pack,v.variant_id]))};
  };
  const products=[await product('A'),await product('B')].sort((a,b)=>a.id.localeCompare(b.id));
  const [p,empty]=products;
  const {variants:v}=p;
  for(const days of [30,60]){
    const received=await read(`select public.receive_fulfillment_product_packages('${owner}',${custody},'${store}',jsonb_build_object('variant_id','${v[10]}','receiving_reference','ASSEMBLY-${days}',
      'supplier_lot_number','LOT-${days}','package_count',1,'manufactured_at','2025-01-01','expires_at',current_date+${days}),gen_random_uuid());`,seller,'authenticated');
    const stamp=await exec(`select updated_at::text from public.batches where id='${received.batch_id}';`);
    await exec(`select public.review_fulfillment_package_quality('${owner}',${custody},'${store}','${received.receipt_id}',${lit(stamp)},
      ${json({decision:'release',package_count:1,inspection_reference:'Synthetic assembly quality',review_notes:'Fictional intact stock',identity_checked:true,condition_checked:true,expiry_checked:true})},gen_random_uuid());`,seller,'authenticated');
  }
  let policy;
  if (!privatePilotOffers) policy=await read(`select app_private.confirm_mixed_kit_policy_review('${owner}','${account}',app_private.mixed_kit_policy_review_context('${owner}','${account}'),
    ${json({reference:'Synthetic assembly one kit rule',account_source_checked:true,quantity_rule_checked:true,independent_price_terms_required:true})},gen_random_uuid());`,seller);
  const selection={[v[6]]:1,[v[12]]:1};
  const api=(op,k=null,payload=null)=>`select public.shared_stock_checkout('${account}',${k?lit(k):'null'},${lit(op)},${json(payload)});`;
  const reviewSql=(s=selection)=>`select app_private.read_shared_stock_checkout_review('${account}',${json(s)});`;
  await deny(reviewSql(),privatePilotOffers?/23514: shared_stock_checkout_policy_required/:/23514: shared_stock_checkout_offer_required/);
  await deny(reviewSql(),/42501/,outsider);
  await deny(reviewSql(),/42501/,buyer,'authenticated');
  const approve=variant=>exec(`select app_private.review_shared_stock_checkout_offer('${owner}','${account}','${variant}',true,'Synthetic reviewed assembly offer',gen_random_uuid(),
    app_private.current_shared_stock_checkout_pack((select a from public.bulk_buyer_accounts a where id='${account}'),'${variant}'));`,seller);
  if (privatePilotOffers) {
    const key=randomUUID();
    const approval=(snapshot,request=key,target=account)=>`select public.private_pilot_offer_approval(
      '${owner}','${target}',${request?lit(request):'null'},${snapshot?json(snapshot):'null'});`;
    await deny(approval(null,null),/42501/,seller,'authenticated');
    await exec(`insert into app_private.private_pilot_offer_scope(account_id,owner_id,location_id,approver_id,buyer_id,
      six_variant_id,twelve_variant_id,six_price_cents,twelve_price_cents,shipping_cents)
      values('${account}','${owner}','${store}','${seller}','${buyer}','${v[6]}','${v[12]}',1006,1012,500);`);
    await deny(approval(null,null),/42501/,buyer,'authenticated');
    await deny(approval(null,null),/42501/,outsider,'authenticated');
    await deny(approval(null,null,randomUUID()),/42501/,seller,'authenticated');
    const snapshot=await read(approval(null,null),seller,'authenticated');
    eq(snapshot.six.variant_id,v[6]);eq(snapshot.twelve.variant_id,v[12]);eq(snapshot.location_id,store);
    eq(await exec(`select count(*) from app_private.shared_stock_checkout_offers where account_id='${account}';`),'0');
    await deny(approval({...snapshot,six:{...snapshot.six,unit_price_cents:1}}),/40001/,seller,'authenticated');
    eq(await exec(`select count(*) from app_private.mixed_kit_policy_events where account_id='${account}';`),'0');
    const approved=await read(approval(snapshot),seller,'authenticated');
    deep(await read(approval(snapshot),seller,'authenticated'),{...approved,replayed:true});
    await deny(approval(snapshot,randomUUID()),/23505/,seller,'authenticated');
    eq(await exec(`select count(*) from app_private.shared_stock_checkout_offers where account_id='${account}';`),'2');
    policy={policy_event_id:await exec(`select id from app_private.mixed_kit_policy_events where account_id='${account}';`)};
  } else {
    await approve(v[6]);await approve(v[12]);
  }
  await approve(empty.variants[6]);
  eq((await read(api('list'),buyer,'authenticated')).offers.length,3);
  const review=await read(reviewSql(),buyer);
  eq(review.policy_id,policy.policy_event_id);
  eq(review.subtotal_cents,2018);eq(review.total_cents,privatePilotOffers?2518:2669);
  eq(await exec(`select count(*) from public.batches where variant_id in ('${v[6]}','${v[12]}');`),'0');
  await deny(reviewSql({[v[1]]:1}),/23514: shared_stock_checkout_pack_unavailable/);
  const state=()=>exec(`select md5(jsonb_build_array((select jsonb_agg(to_jsonb(b) order by id) from public.batches b),
    (select count(*) from app_private.shared_stock_checkout_requests),(select count(*) from app_private.shared_stock_assembly_holds),
    (select count(*) from public.orders),(select count(*) from public.payment_transactions),(select count(*) from public.fulfillment_stock_ledger))::text);`);
  const browser=browserOptions?await (await import('./shared-stock-browser.mjs')).openSharedStockBrowser({adapter,buyer,account,owner,seller,inspector:outsider,...browserOptions}):null;
  try{
  const before=await state(),key=browser?.request??randomUUID();
  const hold=(r=review,k=key)=>`select app_private.hold_shared_stock_checkout('${account}','${k}',${json(r)});`;
  await deny(hold({...review,total_cents:1}),/40001: shared_stock_checkout_review_changed/);
  const impossible=await read(reviewSql({...selection,[empty.variants[6]]:1}),buyer);
  await deny(hold(impossible),/23514: shared_stock_hold_insufficient/);
  eq(await state(),before);
  await adapter.withHeldSql(`${identity(buyer)}${hold()}`,async()=>await deny(hold(review,randomUUID()),/40001/));
  eq(await state(),before);
  if(browser)await browser.hold(Object.keys(selection));
  const pending=(await read(browser?api('read',key):api('hold',key,review),buyer,'authenticated')).document;
  eq(pending.status,'awaiting_assembly');eq(pending.can_confirm,false);
  const lookup=`select app_private.read_shared_stock_checkout_request('${account}','${key}');`;
  deep(await read(lookup,buyer),{request_id:key,status:'awaiting_assembly',review});
  deep(await read(hold(),buyer),{request_id:key,status:'awaiting_assembly',review,replayed:true});
  await deny(hold({...review,total_cents:1}),/23505: shared_stock_checkout_request_conflict/);
  await deny(hold(review,randomUUID()),/23514: shared_stock_hold_insufficient/);
  await deny(lookup,/42501/,outsider);
  eq(await exec(`select count(*) from public.bulk_buyer_orders where account_id='${account}';`),'0');
  eq(await exec(`select count(*) from public.payment_transactions;`),'0');
  await deny(`insert into public.bulk_buyer_orders(account_id,request_id) values('${account}','${key}');`,/23514: shared_stock_checkout_awaiting_assembly/);
  eq(await exec(`select sum(quantity_available) from public.batches where product_id='${p.id}' and status='held';`),'2');
  const holdId=await exec(`select hold_id from app_private.shared_stock_checkout_request_holds where account_id='${account}' and request_id='${key}';`);
  const buyerRequests=`select public.list_shared_stock_requests('${account}',null);`;
  const staffRequests=(scope=null)=>`select public.list_shared_stock_requests(null,${scope?lit(scope):'null'});`;
  const originalBeforeDiscovery=await state();
  deep((await read(buyerRequests,buyer,'authenticated')).items.map(item=>[item.request_id,item.total_cents,item.closed]),[[key,review.total_cents,false]]);
  await deny(buyerRequests,/42501/,outsider,'authenticated');
  await deny(buyerRequests,/42501/,buyer,'anon');
  deep((await read(staffRequests(),buyer,'authenticated')).items,[]);
  deep((await read(staffRequests(),outsider,'authenticated')).items,[]);
  deep((await read(staffRequests(owner),seller,'authenticated')).items.map(item=>[item.hold_id,item.phase]),[[holdId,'assemble']]);
  deep((await read(staffRequests(randomUUID()),seller,'authenticated')).items,[]);
  eq(await state(),originalBeforeDiscovery);
  const staff=(op,hold=holdId,action=null,payload=null)=>`select public.shared_stock_staff('${owner}','${account}','${key}',${hold?lit(hold):'null'},${lit(op)},${action?lit(action):'null'},${json(payload)});`;
  await deny(staff('work',null),/42501/,buyer,'authenticated');
  await deny(staff('work',randomUUID()),/42501/,seller,'authenticated');
  if(providerInspection){
    await deny(staff('work',null),/42501/,outsider,'authenticated');
    await deny(staff('work'),/42501/,outsider,'authenticated');
    await deny(staff('assignment',null),/42501/,outsider,'authenticated');
  }
  eq((await read(staff('work',null),seller,'authenticated')).holds[0].hold_id,holdId);
  eq((await read(staff('assignment',null),seller,'authenticated')).phase,'waiting');
  const manifestSql=`select app_private.read_shared_stock_assembly_manifest('${holdId}');`;
  const beforeManifest=await state(),manifest=await read(manifestSql,seller);
  eq(manifest.preview_only,true);
  deep(manifest.requested_output.map(o=>o.contributions.map(c=>[c.lot,c.units,c.first_output_unit,c.last_output_unit])),
    [[['LOT-30',6,1,6]],[['LOT-30',4,1,4],['LOT-60',8,5,12]]]);
  deep(manifest.remaining_singles.map(l=>[l.lot,l.single_units]),[['LOT-60',2]]);
  await deny(manifestSql,/42501/,buyer);
  eq(await state(),beforeManifest);
  await adapter.withRolledBackSql(`update auth.users set banned_until=now()+interval '1 day' where id='${buyer}';`,async query=>{
    await query(identity(buyer));await assert.rejects(query(lookup),{code:'42501'});checks++;
  });
  await adapter.withRolledBackSql(`update public.batches set status='recalled' where product_id='${p.id}';`,async query=>{
    await query(identity(buyer));
    eq(Object.values((await query(lookup)).rows[0])[0].status,'assembly_hold_changed');
    await query(identity(seller));
    await assert.rejects(query(manifestSql),{code:'23514',message:'shared_stock_manifest_hold_changed'});checks++;
  });
  const completionReview={manifest,unopened_packages:Object.fromEntries(manifest.source_packages.map(s=>[s.batch_id,0])),
    outputs_counted:{1:2,6:1,12:1},output_expiry:manifest.source_packages[0].expires_on,reference:'Synthetic lot position and pack count',
    physically_assembled:true,lot_positions_verified:true,unopened_condition_checked:true};
  let completionKey=randomUUID();
  const complete=(r=completionReview,k=completionKey)=>`select app_private.complete_shared_stock_assembly('${holdId}',${json(r)},'${k}');`;
  const beforeCompletion=await state();
  await deny(complete(),/42501/,buyer);
  if(providerInspection)await deny(staff('complete',holdId,completionKey,completionReview),/42501/,outsider,'authenticated');
  await deny(complete({...completionReview,output_expiry:'2099-12-31'}),/23514: shared_stock_completion_manifest_changed/,seller);
  await deny(complete({...completionReview,outputs_counted:{1:3,6:1,12:1}}),/23514: shared_stock_completion_counts_changed/,seller);
  eq(await state(),beforeCompletion);
  if(browser)completionKey=await browser.assemble(holdId,completionReview);
  else eq((await read(staff('complete',holdId,completionKey,completionReview),seller,'authenticated')).phase,'independent_review_needed');
  const completed=await read(`select result from app_private.shared_stock_assembly_completions where hold_id='${holdId}';`);
  const originalAssembly=await read(staff('work'),seller,'authenticated');
  eq(originalAssembly.completion_key,completionKey);deep(originalAssembly.completion_review,completionReview);
  eq(completed.status,'awaiting_quality_review');
  deep(completed.outputs.map(o=>[o.size,o.packages]).sort((a,b)=>a[0]-b[0]),[[1,2],[6,1],[12,1]]);
  deep(await read(complete(),seller),{...completed,replayed:true});
  await deny(complete(completionReview,randomUUID()),/23505: shared_stock_completion_request_conflict/,seller);
  eq((await read(lookup,buyer)).status,'awaiting_quality_review');
  eq(await exec(`select count(*) from public.fulfillment_stock_ledger where source_id='${holdId}' and event_type='shared_assembly_consume' and quantity_delta=-1;`),'2');
  eq(await exec(`select count(*) from public.batches b join app_private.shared_stock_assembly_outputs o on o.batch_id=b.id where o.hold_id='${holdId}' and b.status='quarantined' and b.quantity_available=0;`),'3');
  await deny(`update public.batches set status='available' where id='${completed.outputs[0].batch_id}';`,/23514: shared_stock_assembly_output_quarantined/,seller);
  eq(await exec(`select count(*) from public.order_inventory_reservations;`),'0');
  if(!providerInspection){
    const reviewerMember=randomUUID();
    await exec(`insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by) values('${reviewerMember}','${owner}','${outsider}','client_manager','${seller}');
    insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by) values('${store}','client','${reviewerMember}','manager','${seller}');`);
  }else{
    eq((await read(staff('work',null),outsider,'authenticated')).holds[0].hold_id,holdId);
    eq((await read(staff('work'),outsider,'authenticated')).phase,'inspect');
    deep((await read(staffRequests(),outsider,'authenticated')).items.map(item=>[item.hold_id,item.phase]),[[holdId,'inspect']]);
    await deny(`select public.review_fulfillment_package_quality('${owner}',${custody},'${store}',gen_random_uuid(),now(),'{}',gen_random_uuid());`,
      /42501: fulfillment_receiving_access_denied/,outsider,'authenticated');
    for(const change of [
      `update public.fulfillment_provider_members set status='disabled' where id='${inspectorMember}';`,
      `update public.fulfillment_location_assignments set version=version+1 where id='${delegation.assignment_id}';`,
      `update public.fulfillment_client_services set status='disabled' where relationship_id='cb900000-0000-4000-8000-000000000002';`,
    ])await adapter.withRolledBackSql(change,async query=>{
      await query(identity(outsider,'authenticated'));
      await assert.rejects(query(staff('work')),{code:'42501'});checks++;
    });
  }
  const qualityData={outputs_counted:Object.fromEntries(completed.outputs.map(o=>[o.batch_id,o.packages])),trace_checked:true,expiry_checked:true,
    condition_checked:true,reference:'Synthetic independent inspection'};
  let qualityKey=randomUUID();
  const quality=(r=qualityData)=>`select app_private.review_shared_stock_assembly_quality('${holdId}',${json(r)},'${qualityKey}');`;
  const handoff=`select app_private.read_shared_stock_order_handoff_plan('${account}','${key}');`;
  const beforeInspection=providerInspection?await state():null;
  await deny(handoff,/23514: shared_stock_handoff_quality_required/);
  await deny(quality(),/42501: shared_stock_quality_independent_reviewer_required/,seller);
  await deny(quality({...qualityData,outputs_counted:{}}),/23514: shared_stock_quality_review_changed/,outsider);
  await adapter.withRolledBackSql(`update public.batches set status='recalled' where id='${manifest.source_packages[0].batch_id}';`,async query=>{
    await query(identity(outsider));
    await assert.rejects(query(quality()),{code:'23514',message:'shared_stock_quality_review_changed'});checks++;
  });
  await adapter.withRolledBackSql(`update public.batches set status='recalled' where id='${manifest.source_packages[0].batch_id}';
    update public.batches set status='depleted' where id='${manifest.source_packages[0].batch_id}';`,async query=>{
    await query(identity(buyer));
    eq(Object.values((await query(lookup)).rows[0])[0].status,'assembly_hold_changed');
    await query(identity(outsider));
    await assert.rejects(query(quality()),{code:'23514',message:'shared_stock_quality_review_changed'});checks++;
  });
  eq((await read(staff('work'),seller,'authenticated')).phase,'independent_review_needed');
  await deny(staff('inspect',holdId,qualityKey,qualityData),/42501: shared_stock_quality_independent_reviewer_required/,seller,'authenticated');
  if(browser)qualityKey=await browser.inspect(holdId,completed,qualityData);
  else eq((await read(staff('inspect',holdId,qualityKey,qualityData),outsider,'authenticated')).phase,'inspected');
  const originalInspection=await read(staff('work'),outsider,'authenticated');
  eq(originalInspection.completion_review,null);eq(originalInspection.inspection_key,qualityKey);deep(originalInspection.inspection_review,qualityData);
  const inspected={hold_id:holdId,status_at_review:'quality_review_recorded',still_quarantined:true,replayed:false};
  eq(inspected.status_at_review,'quality_review_recorded');eq(inspected.still_quarantined,true);
  deep(await read(quality(),outsider),{...inspected,replayed:true});
  if(providerInspection){
    eq(await exec(`select count(*) from app_private.shared_stock_assembly_quality_reviews where hold_id='${holdId}'
      and actor_id='${outsider}' and delegation_id='${delegation.delegation_id}' and delegation_version=1;`),'1');
    await deny(delegate(false,2,randomUUID()),/40001: shared_stock_inspection_delegation_changed/,seller,'authenticated');
    eq((await read(delegate(false,1,randomUUID()),seller,'authenticated')).enabled,false);
    await deny(staff('inspect',holdId,qualityKey,qualityData),/42501/,outsider,'authenticated');
    eq(await exec(`select count(*) from app_private.shared_stock_assembly_quality_reviews where hold_id='${holdId}';`),'1');
    eq(await state(),beforeInspection);
  }
  const beforeHandoff=await state(),handoffPlan=await read(handoff,buyer);
  eq(handoffPlan.order_ready,false);eq(handoffPlan.request_id,key);eq(handoffPlan.canonical_input.expected_total,review.total_cents);
  deep(handoffPlan.canonical_input.lines.map(l=>[l.variant_id,l.batch_id,l.quantity]).sort(),
    completed.outputs.filter(o=>o.size!==1).map(o=>[o.target.variant_id,o.batch_id,1]).sort());
  eq(await state(),beforeHandoff);
  await deny(handoff,/42501/,outsider);
  await adapter.withRolledBackSql(`update public.batches set status='recalled' where id='${completed.outputs.find(o=>o.size===6).batch_id}';`,async query=>{
    await query(identity(buyer));
    await assert.rejects(query(handoff),{code:'23514',message:'shared_stock_handoff_output_changed'});checks++;
  });
  await deny(`update public.batches set status='available' where id='${completed.outputs[0].batch_id}';`,/23514: shared_stock_assembly_output_quarantined/,outsider);
  eq(await exec(`select count(*) from public.payment_transactions;`),'0');
  const confirm=`select app_private.confirm_shared_stock_order('${account}','${key}');`;
  await deny(confirm,/23514: shared_stock_lot_approval_required/);
  const beforeAssign=await state();
  const lots=handoffPlan.canonical_input.lines.map(l=>`'${l.batch_id}'::uuid`).join(',');
  const assign=`select app_private.approve_shared_stock_order_lots('${owner}','${account}','${key}',array[${lots}],'Synthetic reviewed output assignment');`;
  await deny(assign,/42501/,buyer);
  const saleReview=await read(staff('assignment',null),seller,'authenticated');
  eq(saleReview.phase,'assign');
  deep((await read(staffRequests(),seller,'authenticated')).items.map(item=>[item.request_id,item.phase]),[[key,'assign']]);
  deep((await read(staffRequests(),outsider,'authenticated')).items,[]);
  await deny(staff('assign',null,null,{lots:saleReview.lots.slice(1),reference:'Wrong lot set',reviewed:true}),/23514/,seller,'authenticated');
  await deny(staff('assign',null,null,{lots:saleReview.lots,reference:'Synthetic reviewed output assignment',reviewed:true}),/42501/,outsider,'authenticated');
  if(browser)await browser.assign();
  else eq((await read(staff('assign',null,null,{lots:saleReview.lots,reference:'Synthetic reviewed output assignment',reviewed:true}),seller,'authenticated')).phase,'assigned');
  await exec(assign,seller);
  eq(await state(),beforeAssign);
  eq((await read(api('read',key),buyer,'authenticated')).document.can_confirm,true);
  await adapter.withRolledBackSql(`update public.batches set status='recalled' where id='${manifest.source_packages[0].batch_id}';`,async query=>{
    await query(identity(buyer));
    await assert.rejects(query(confirm),{code:'23514',message:'shared_stock_handoff_ancestor_hold'});checks++;
  });
  await adapter.withRolledBackSql('',async query=>{
    await query(identity(buyer));await query(confirm);
    await assert.rejects(query(`update public.batches set quantity_available=1 where id='${handoffPlan.canonical_input.lines[0].batch_id}';`),
      {code:'23514',message:'shared_stock_assembly_output_quarantined'});checks++;
  });
  if(browser)await browser.confirm();
  eq((await read(api(browser?'read':'confirm',key),buyer,'authenticated')).document.status,'confirmed');
  const orderProof=await read(confirm,buyer);
  const orderId=orderProof.request?.confirmation?.order_id;
  assert.ok(orderId);checks++;
  deep(await read(confirm,buyer),orderProof);
  eq(await exec(`select payment_status from public.orders where id='${orderId}';`),'pending');
  eq(await exec(`select count(*) from public.order_inventory_reservations where order_id='${orderId}' and status='allocated';`),'2');
  eq(await exec(`select count(*) from public.fulfillment_stock_ledger where source_id='${orderId}' and event_type='bulk_order_reserve' and quantity_delta=-1;`),'2');
  const packBefore=await state();
  await deny(`select public.read_fulfillment_packing_snapshot('${owner}',${custody},'${store}','${orderId}');`,/23514: fulfillment_packing_order_not_released/,seller,'authenticated');
  eq(await state(),packBefore);
  if(sandboxAcceptance)await sandboxAcceptance({adapter,owner,account,buyer,seller,request:key,order:orderId,store,
    custodian:providerInspection?provider:null});
  if(adapter.withRolledBackSql){
    // Exercise the database after the signed webhook boundary. Roll back before
    // testing the original unpaid cancellation against the same order.
    const providerId=randomUUID();
    await adapter.withRolledBackSql('',async query=>{
      await query(`
        insert into public.payment_providers(id,tenant_id,provider_type,status,display_name,
          environment,onboarding_status,health_status,external_account_id,config_public)
        values('${providerId}','${owner}','stripe_direct','active','Synthetic Stripe sandbox',
          'test','connected','healthy','acct_SyntheticCheckout','{"testMode":true}');
        insert into app_private.shared_stock_test_payment_accounts values('${account}','${providerId}');
      `);
      await query(identity(buyer,'authenticated'));
      const start=`select public.begin_shared_stock_test_payment('${account}','${key}','${providerId}') as payment`;
      const {rows:[{payment}]}=await query(start);
      const {payment_transaction_id:transactionId,amount_cents:amount}=payment;
      eq(payment.order_id,orderId);
      deep((await query(start)).rows[0].payment,payment);
      const {rows:[{payment_request:paymentRequest}]}=await query(`select public.shared_stock_checkout('${account}','${key}','read',null) as payment_request`);
      eq(paymentRequest.document.test_payment_started,true);
      eq(paymentRequest.document.can_cancel,false);
      await query('reset role');
      const settlement=`select reason from public.process_verified_payment_webhook(
        'stripe_direct','cs_test_SyntheticCheckout','evt_synthetic_checkout','checkout.session.completed','paid','{}',
        '${owner}','${orderId}','${transactionId}','${providerId}','acct_SyntheticCheckout',${amount},'USD',repeat('a',64))`;
      await query("set local request.jwt.claim.role='service_role'; set local request.jwt.claims='{\"role\":\"service_role\"}'");
      const attach=`select public.attach_shared_stock_test_session('${transactionId}','${providerId}','cs_test_SyntheticCheckout') as attached`;
      eq((await query(attach)).rows[0].attached,true);
      eq((await query(attach)).rows[0].attached,true);
      eq((await query(settlement)).rows[0].reason,'synced');
      eq((await query(settlement)).rows[0].reason,'already-processed');
      const {rows:[paid]}=await query(`select o.payment_status,l.status,l.hold_code from public.orders o
        join public.fulfillment_linked_orders l on l.retail_order_id=o.id where o.id='${orderId}'`);
      deep(paid,{payment_status:'paid',status:'review_required',hold_code:'payment_review'});
      await query('savepoint packing_hold');
      await query(identity(seller,'authenticated'));
      await assert.rejects(query(`select public.read_fulfillment_packing_snapshot('${owner}',${custody},'${store}','${orderId}')`),
        {code:'23514',message:'fulfillment_packing_source_or_hold'});checks++;
      await query('rollback to savepoint packing_hold');
      const release=`select public.release_shared_stock_test_payment('${orderId}','${transactionId}','evt_synthetic_checkout') as released`;
      eq((await query(release)).rows[0].released,true);
      eq((await query(release)).rows[0].released,true);
      eq((await query(`select count(*)::integer as count from public.fulfillment_linked_order_events e
        join public.fulfillment_linked_orders l on l.id=e.linked_order_id where l.retail_order_id='${orderId}'
        and e.event_type='payment_released'`)).rows[0].count,1);
      const packing=`select public.read_fulfillment_packing_snapshot('${owner}',${custody},'${store}','${orderId}') as snapshot`;
      await query(identity(seller,'authenticated'));
      const {rows:[{snapshot}]}=await query(packing);
      deep(snapshot.lines.map(line=>line.units_per_pack).sort((a,b)=>a-b),[6,12]);
      for(const line of snapshot.lines){
        const output=completed.outputs.find(output=>output.batch_id===line.batch_id);
        deep(line.supplier_lot_number,[...new Set(output.trace.map(source=>source.lot))].sort().join(', '));
      }
      await query('reset role');
      await query('savepoint shipment');
      await assert.rejects(query(`insert into public.shipments(order_id) values('${orderId}')`),
        {code:'23514',message:'shared_stock_test_order_cannot_ship'});checks++;
      await query('rollback to savepoint shipment');
      await query(`update public.batches set status='recalled' where id='${manifest.source_packages[0].batch_id}'`);
      await query(identity(seller,'authenticated'));
      await assert.rejects(query(packing),
        {code:'23514',message:'fulfillment_packing_lot_not_released'});checks++;
    });
    eq(await exec(`select payment_status from public.orders where id='${orderId}';`),'pending');
    await adapter.withRolledBackSql('',async query=>{
      const liveProvider=randomUUID(),testProvider=randomUUID();
      const liveAccount='acct_SyntheticLiveMerchant';
      const checkoutSession='cs_live_SyntheticCheckout';
      const event='evt_synthetic_live_checkout';
      const liveConfiguration=`'{"liveDirectMode":true,"merchantAccountVerified":true,"webhookVerified":true}'`;
      const testConfiguration=`'{"testMode":true}'`;
      const start=`select public.begin_shared_stock_live_payment('${account}','${key}','${liveProvider}') as payment`;
      const orderView=`select public.shared_stock_checkout('${account}','${key}','read',null)->'document' as document`;
      async function rejects(statement,code,message){
        await query('savepoint expected_rejection');
        await assert.rejects(query(statement),{code,message});checks++;
        await query('rollback to savepoint expected_rejection');
      }
      await query(`insert into public.payment_providers(id,tenant_id,provider_type,status,display_name,
        environment,onboarding_status,health_status,external_account_id,config_public,config_secret_ref) values
        ('${liveProvider}','${owner}','stripe_direct','active','Synthetic live merchant',
          'live','connected','healthy','${liveAccount}',${liveConfiguration},'synthetic-live-secret'),
        ('${testProvider}','${owner}','stripe_direct','active','Synthetic sandbox',
          'test','connected','healthy','${liveAccount}',${testConfiguration},null);
        insert into app_private.shared_stock_live_payment_accounts(account_id,provider_id) values('${account}','${liveProvider}');
        insert into app_private.shared_stock_test_payment_accounts values('${account}','${testProvider}');`);
      await query('savepoint provider_owner');
      await assert.rejects(query(`insert into public.payment_providers(tenant_id,provider_type,display_name,environment,external_account_id,config_public,config_secret_ref)
        values('${owner}','stripe_direct','Duplicate merchant','live','${liveAccount}',${liveConfiguration},'synthetic-live-secret')`),
        {code:'23505',constraint:'stripe_direct_external_account_mode_uidx'});checks++;
      await query('rollback to savepoint provider_owner');
      const separateMerchant='acct_SyntheticSeparateMerchant';
      await query(`insert into public.payment_providers(tenant_id,provider_type,display_name,environment,external_account_id,config_public)
        values('${owner}','stripe_direct','Separate merchant','test','${separateMerchant}',${testConfiguration})`);
      await query('savepoint provider_tenant');
      await assert.rejects(query(`insert into public.payment_providers(tenant_id,provider_type,display_name,environment,external_account_id,config_public,config_secret_ref)
        values('cb200000-0000-4000-8000-000000000002','stripe_direct','Cross-tenant merchant','live','${separateMerchant}',${liveConfiguration},'synthetic-live-secret')`),
        {code:'23P01',constraint:'stripe_direct_external_account_single_tenant'});checks++;
      await query('rollback to savepoint provider_tenant');
      await query(identity(buyer,'authenticated'));
      eq((await query(orderView)).rows[0].document.live_payment_provider,null);
      await rejects(start,'23514','shared_stock_live_payment_order_unavailable');
      await query('reset role');
      // Model a fresh order confirmed after enrollment, using the same fixture and rolling back.
      await query(`update app_private.shared_stock_live_payment_accounts set enabled_at='2000-01-01' where account_id='${account}';`);
      await query(identity(outsider,'authenticated'));
      await query('savepoint unauthorized');
      await assert.rejects(query(start));checks++;
      await query('rollback to savepoint unauthorized');
      await query(identity(buyer,'authenticated'));
      eq((await query(orderView)).rows[0].document.live_payment_provider,liveProvider);
      await rejects(`select public.begin_shared_stock_test_payment('${account}','${key}','${testProvider}')`,
        '23514','shared_stock_live_order_cannot_use_test_payment');
      const {rows:[{payment}]}=await query(start);
      const {payment_transaction_id:tx,amount_cents:amount}=payment;
      eq(payment.order_id,orderId);
      deep((await query(start)).rows[0].payment,payment);
      const {rows:[{document:paying}]}=await query(orderView);
      eq(paying.live_payment_started,true);
      eq(paying.can_cancel,false);
      const attach=`select public.attach_shared_stock_live_session('${tx}','${liveProvider}','${checkoutSession}') as attached`;
      await rejects(attach,'42501','permission denied for function attach_shared_stock_live_session');
      await query('reset role');
      await query(`set local request.jwt.claim.role='service_role'; set local request.jwt.claims='{"role":"service_role"}'`);
      const release=`select public.release_shared_stock_live_payment('${orderId}','${tx}','${event}') as released`;
      await rejects(release,'23514','shared_stock_live_payment_proof_required');
      await rejects(`select public.attach_shared_stock_live_session('${tx}','${liveProvider}','cs_test_SyntheticCheckout')`,
        '22023','shared_stock_live_session_invalid');
      eq((await query(attach)).rows[0].attached,true);
      eq((await query(attach)).rows[0].attached,true);
      const settle=`select reason from public.process_verified_payment_webhook(
        'stripe_direct','${checkoutSession}','${event}','checkout.session.completed','paid','{}',
        '${owner}','${orderId}','${tx}','${liveProvider}','${liveAccount}',${amount},'USD',repeat('a',64))`;
      eq((await query(settle)).rows[0].reason,'synced');
      eq((await query(settle)).rows[0].reason,'already-processed');
      await rejects(`select public.release_shared_stock_test_payment('${orderId}','${tx}','${event}')`,
        '23514','shared_stock_test_payment_proof_required');
      eq((await query(release)).rows[0].released,true);
      eq((await query(release)).rows[0].released,true);
      const {rows:events}=await query(`select e.evidence->>'source' as source from public.fulfillment_linked_order_events e
        join public.fulfillment_linked_orders l on l.id=e.linked_order_id where l.retail_order_id='${orderId}'
          and e.event_type='payment_released'`);
      deep(events,[{source:'stripe_live_payment'}]);
      await query(identity(seller,'authenticated'));
      const {rows:[{snapshot}]}=await query(`select public.read_fulfillment_packing_snapshot('${owner}',${custody},'${store}','${orderId}') as snapshot`);
      deep(snapshot.lines.map(line=>line.units_per_pack).sort((a,b)=>a-b),[6,12]);
    });
  }
  if(browser)await browser.cancel();
  const cancelled=(await read(api(browser?'read':'cancel',key),buyer,'authenticated')).document;
  eq(cancelled.status,'cancelled');deep((await read(api('cancel',key),buyer,'authenticated')).document,cancelled);
  deep((await read(buyerRequests,buyer,'authenticated')).items.map(item=>[item.request_id,item.order_number,item.closed]),[[key,cancelled.order_number,true]]);
  deep((await read(staffRequests(),seller,'authenticated')).items,[]);
  deep(await read(`select public.cancel_bulk_buyer_order('${orderId}','${orderId}');`,buyer,'authenticated'),{status:'cancelled'});
  eq(await exec(`select status from public.orders where id='${orderId}';`),'cancelled');
  eq(await exec(`select count(*) from public.fulfillment_stock_ledger where source_id='${orderId}' and event_type='bulk_order_release' and quantity_delta=1;`),'2');
  eq(await exec(`select count(*) from public.batches where id in (${lots}) and status='quarantined' and quantity_available=1;`),'2');
  eq(await exec(`select count(*) from public.payment_transactions;`),'0');
  if(process.env.STRADA_BACKORDER_CHECKS==='1')checks+=await (await import('./supplier-backorders.mjs')).runSupplierBackorders(adapter,here,{owner,account,buyer,seller,store,variant:v[6]});
  return checks;
  }finally{await browser?.close();}
}
