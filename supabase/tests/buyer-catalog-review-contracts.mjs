import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {prepareReviewedCatalog} from './reviewed-catalog-helper.mjs';
import {loadProduction} from '../../tests/helpers/load-production.mjs';

// Caller supplies only its fresh disposable native loopback clone, never a URL.
export async function runBuyerCatalogReviewContracts(adapter,here){
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',
  outsider='cb100000-0000-4000-8000-000000000003',location='cb400000-0000-4000-8000-000000000001',warehouse='cb400000-0000-4000-8000-000000000002',
  provider='cb900000-0000-4000-8000-000000000001',membership=randomUUID();
 const identity=(user=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const quote=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`,parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;},deep=(...v)=>{assert.deepEqual(...v);checks++;};
 const deny=async(sql,pattern)=>{const result=await adapter.spawnSql(sql).done;eq(result.status,1,result.stdout);assert.match(result.stderr,pattern);checks++;};
 await adapter.exec(`update public.tenants set status='active' where id='${owner}';update public.fulfillment_provider_accounts set status='active' where id='${provider}';
  update app_private.organization_pricing_settings set mode='standard' where tenant_id='${owner}';
  update public.bulk_buyer_accounts set fulfillment_location_id='${location}',shipping_cents=0,tax_basis_points=0,pricing_tier=null where tenant_id='${owner}';
  insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by) values('${membership}','${owner}','${actor}','client_owner','${actor}');
  insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by)
   values('${location}','client','${membership}','manager','${actor}'),('${warehouse}','client','${membership}','manager','${actor}');`);
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`);
 const call=(variant,batch,accountId=account)=>`select public.read_fulfillment_buyer_catalog_review('${owner}','${accountId}','${variant}','${batch}');`;
 const read=async(v,b)=>parse(await adapter.exec(`${identity()}${call(v,b)}`));
 const state=()=>scalar(`select jsonb_build_array((select count(*) from public.bulk_buyer_catalog),(select count(*) from public.bulk_buyer_audit),
  (select count(*) from public.fulfillment_access_request_receipts),(select count(*) from public.orders),(select count(*) from public.payment_transactions),
  (select jsonb_agg(to_jsonb(b) order by id) from public.batches b),(select jsonb_agg(to_jsonb(s) order by id) from public.fulfillment_stock_balances s),
  (select count(*) from public.fulfillment_stock_ledger));`);
 eq(await scalar(`select has_function_privilege('authenticated','public.read_fulfillment_buyer_catalog_review(uuid,uuid,uuid,uuid)','EXECUTE');`),'true');
 for(const role of ['anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','public.read_fulfillment_buyer_catalog_review(uuid,uuid,uuid,uuid)','EXECUTE');`),'false');
 const draft=parse(await adapter.exec(`${identity()}select public.create_fulfillment_product_draft('${owner}',${quote({name:'Synthetic catalog review',slug:'synthetic-catalog-review',family_code:'CATREVIEW',classification:'cosmetic',requires_age_gate:false,
  packs:[1,6,10,12].map(size=>({units_per_pack:size,price_cents:size*100}))})},gen_random_uuid());`));
 const pub=parse(await adapter.exec(`${identity()}select public.read_fulfillment_product_publication('${owner}','${draft.product_id}');`));
 await adapter.exec(`${identity()}select public.mark_fulfillment_product_catalog_ready('${owner}','${draft.product_id}',${quote(pub)},'{"reference":"SYNTHETIC-REVIEW","notes":"Fictional pack eligibility","identity_checked":true,"prices_checked":true,"compliance_checked":true}',gen_random_uuid());`);
 const receive=async(pack,reference,count=5,source=location,custodian=null,expiry='2099-12-31')=>parse(await adapter.exec(`${identity()}select public.receive_fulfillment_product_packages('${owner}',${custodian?`'${custodian}'`:'null'},'${source}',${quote({variant_id:pack.variant_id,receiving_reference:reference,supplier_lot_number:'SYNTHETIC-SUPPLIER',package_count:count,manufactured_at:expiry&&expiry<'2025-01-01'?'2019-01-01':'2025-01-01',expires_at:expiry})},gen_random_uuid());`));
 const release=async(receipt,count=5,source=location,custodian=null)=>{const stamp=await scalar(`select updated_at::text from public.batches where id='${receipt.batch_id}';`);
  return parse(await adapter.exec(`${identity()}select public.review_fulfillment_package_quality('${owner}',${custodian?`'${custodian}'`:'null'},'${source}','${receipt.receipt_id}','${stamp}',
   '{"decision":"release","package_count":${count},"inspection_reference":"SYNTHETIC-REVIEW","review_notes":"Full fictional counted release","identity_checked":true,"condition_checked":true,"expiry_checked":true}',gen_random_uuid());`));};
 const packs=[];
 for(const pack of draft.variants){const receipt=await receive(pack,'CATALOG-'+pack.units_per_pack);await release(receipt);packs.push({...pack,...receipt});
  const before=await state(),value=await read(pack.variant_id,receipt.batch_id);eq(value.preview_only,true);eq(value.catalog_saved,false);eq(value.inventory_changed,false);
  eq(value.owner_tenant_id,owner);eq(value.account.id,account);eq(value.source.location_id,location);eq(value.source.custodian_provider_id,null);
  eq(value.source.available_packages,5);eq(value.source.batch_available_packages,5);eq(value.pack.units_per_pack,pack.units_per_pack);eq(value.pack.sku,pack.sku);
  eq(value.pack.inventory_only,false);eq(value.pack.base_price_cents,pack.units_per_pack*100);eq(value.pricing.approved_pack_terms,null);eq(value.existing_catalog,null);
  eq(value.lot.origin,'receipt');eq(value.lot.source_receipt_id,receipt.receipt_id);ok(value.lot.quality_event_id);eq(value.lot.expires_at,'2099-12-31');ok(/\.\d{6}Z$/.test(value.lot.updated_at));eq(await state(),before);
 }
 const six=packs.find(p=>p.units_per_pack===6),ten=packs.find(p=>p.units_per_pack===10);
 for(const user of [buyer,outsider])await deny(`${identity(user)}${call(six.variant_id,six.batch_id)}`,/42501/);
 await deny(`${identity()}${call(six.variant_id,six.batch_id,randomUUID())}`,/account_denied/);
 await deny(`${identity()}${call(ten.variant_id,six.batch_id)}`,/lot_unavailable/);
 const quarantined=await receive(six,'QUARANTINE');await deny(`${identity()}${call(six.variant_id,quarantined.batch_id)}`,/lot_unavailable/);
 for(const expiry of [null,'2020-01-01']){const receipt=await receive(six,'EXPIRY-'+String(expiry),1,location,null,expiry);await deny(`${identity()}${call(six.variant_id,receipt.batch_id)}`,/lot_unavailable/);}
 for(const [table,where,change,restore]of [
  ['public.bulk_buyer_accounts',`id='${account}'`,'active=false','active=true'],
  ['public.customers',`id=(select customer_id from public.bulk_buyer_accounts where id='${account}')`,"status='blocked'","status='active'"],
  ['public.fulfillment_locations',`id='${location}'`,"status='held'","status='active'"],
  ['public.batches',`id='${six.batch_id}'`,"status='held'","status='available'"],
  ['public.fulfillment_client_members',`id='${membership}'`,"status='disabled'","status='active'"],
  ['public.tenant_members',`tenant_id='${owner}' and user_id='${actor}'`,"role='viewer'","role='owner'"],
 ]){await adapter.exec(`update ${table} set ${change} where ${where};`);await deny(`${identity()}${call(six.variant_id,six.batch_id)}`,/42501|23514/);await adapter.exec(`update ${table} set ${restore} where ${where};`);}
 // Real initial policy remains inventory-only even after a counted quality release.
 const inventory=parse(await adapter.exec(`${identity()}select public.create_fulfillment_product_draft('${owner}',${quote({name:'Synthetic inventory',slug:'synthetic-inventory-review',family_code:'CATONLY',classification:'cosmetic',requires_age_gate:false,packs:[{units_per_pack:1,inventory_only:true}]})},gen_random_uuid());`));
 const invReceipt=await receive(inventory.variants[0],'NO-SALE');await release(invReceipt);
 await deny(`${identity()}${call(inventory.variants[0].variant_id,invReceipt.batch_id)}`,/sale_pack_required/);
 // Busy tests hold the actual row until the read has returned; no timing proxy.
 for(const lock of [
  `select 1 from app_private.organization_pricing_settings where tenant_id='${owner}' for update`,
  `select 1 from public.bulk_buyer_accounts where id='${account}' for update`,
  `select 1 from public.fulfillment_locations where id='${location}' for update`,
  `select 1 from public.products where id='${draft.product_id}' for update`,
  `select 1 from public.product_variants where id='${six.variant_id}' for update`,
  `select 1 from public.batches where id='${six.batch_id}' for update`,
  `select 1 from public.fulfillment_stock_balances where batch_id='${six.batch_id}' for update`,
 ]){const before=await state();await adapter.withHeldSql(lock,()=>deny(`${identity()}${call(six.variant_id,six.batch_id)}`,/fulfillment_catalog_review_busy/));eq(await state(),before);}
 // Existing terms are read as historical current configuration, never overwritten.
 const seed=await prepareReviewedCatalog(adapter,{identity:identity(),owner,account,variant:six.variant_id,batch:six.batch_id,terms:{unit_price_cents:600,minimum_quantity:1,quantity_increment:1,maximum_quantity:5,price_tiers:[]}});
 await adapter.exec(`${identity()}${seed.sql}`);
 const existing=await read(six.variant_id,six.batch_id);eq(existing.existing_catalog.version,1);eq(existing.existing_catalog.unit_price_cents,600);
 await adapter.withHeldSql(`select 1 from public.bulk_buyer_catalog where id='${existing.existing_catalog.id}' for update`,()=>deny(`${identity()}${call(six.variant_id,six.batch_id)}`,/fulfillment_catalog_review_busy/));
 // Repacking: review the released output, then refuse it after a parent recall.
 const source=await receive(ten,'REPACK-CATALOG',1);await release(source,1);
 const preview=parse(await adapter.exec(`${identity()}select public.preview_fulfillment_package_repack('${owner}',null,'${location}','${source.batch_id}',1,6,1);`));
 const staged=parse(await adapter.exec(`${identity()}select public.stage_fulfillment_repack_work('${owner}',null,'${location}','${source.batch_id}','${preview.source.batch_updated_at}',${preview.source.balance_version},${quote({package_count:1,target_size:6,target_count:1,operation_reference:'SYNTHETIC-CATALOG-REPACK',notes:'Whole counted source staged',identity_checked:true,physical_work_not_started:true})},gen_random_uuid());`));
 const complete=parse(await adapter.exec(`${identity()}select public.complete_fulfillment_repack_work('${owner}',null,'${location}','${staged.work_id}',1,${quote({remaining_source_packages_counted:0,outputs_counted:staged.plan_at_stage.outputs.map(p=>({variant_id:p.variant_id,package_count:p.package_count})),physically_repacked:true,remaining_packages_untouched:true,identity_checked:true,condition_checked:true,expiry_checked:true,inspection_reference:'SYNTHETIC-COUNT',notes:'All fictional output packages counted'})},gen_random_uuid());`));
 const output=complete.conversion.outputs.find(p=>p.units_per_pack===6);
 await deny(`${identity()}${call(output.variant_id,output.batch_id)}`,/lot_unavailable/);
 const qualityPreview=parse(await adapter.exec(`${identity()}select public.read_fulfillment_repack_output_quality('${owner}',null,'${location}','${output.batch_id}');`));
 const outputStamp=await scalar(`select updated_at::text from public.batches where id='${output.batch_id}';`);
 await adapter.exec(`${identity()}select public.review_fulfillment_repack_output_quality('${owner}',null,'${location}','${output.batch_id}','${outputStamp}',${qualityPreview.parent.current_safety_generation},
  '{"decision":"release","package_count":1,"inspection_reference":"SYNTHETIC-OUTPUT","review_notes":"Fictional counted output inspection","identity_checked":true,"condition_checked":true,"expiry_checked":true}',gen_random_uuid());`);
 const outReview=await read(output.variant_id,output.batch_id);eq(outReview.lot.origin,'repack');eq(outReview.lot.parent_batch_id,source.batch_id);ok(typeof outReview.lot.parent_generation==='string');eq(outReview.source.available_packages,1);
 await adapter.withHeldSql(`select 1 from public.batches where id='${source.batch_id}' for update`,()=>deny(`${identity()}${call(output.variant_id,output.batch_id)}`,/output_safety_busy/));
 await adapter.exec(`update public.batches set status='recalled' where id='${source.batch_id}';`);await deny(`${identity()}${call(output.variant_id,output.batch_id)}`,/parent_or_quality_hold/);
 // Same-owner stock in a different warehouse is not the account's source.
 const stored=await receive(six,'WAREHOUSE-CATALOG',5,warehouse,provider);await release(stored,5,warehouse,provider);
 await deny(`${identity()}${call(six.variant_id,stored.batch_id)}`,/source_unavailable/);
 await adapter.exec(`update public.bulk_buyer_accounts set fulfillment_location_id='${warehouse}',commercial_version=commercial_version+1 where id='${account}';`);
 const storedReview=await read(six.variant_id,stored.batch_id);eq(storedReview.source.custodian_provider_id,provider);eq(storedReview.source.location_id,warehouse);
 await adapter.exec(`update public.fulfillment_client_services set status='disabled' where relationship_id='cb900000-0000-4000-8000-000000000002';`);
 await deny(`${identity()}${call(six.variant_id,stored.batch_id)}`,/42501/);
 await adapter.exec(`update public.fulfillment_client_services set status='enabled' where relationship_id='cb900000-0000-4000-8000-000000000002';
  update public.bulk_buyer_accounts set fulfillment_location_id='${location}',pricing_tier='tier_2',commercial_version=commercial_version+1 where id='${account}';
  update app_private.organization_pricing_settings set mode='organization_tier' where tenant_id='${owner}';`);
 await deny(`${identity()}${call(six.variant_id,six.batch_id)}`,/pack_price_required/);
 const priceSnapshot=parse(await adapter.exec(`${identity()}select public.read_fulfillment_pack_tier_price_review('${owner}','${six.variant_id}');`));
 const price=parse(await adapter.exec(`${identity()}select public.approve_fulfillment_pack_tier_price('${owner}','${six.variant_id}',${quote(priceSnapshot)},
  '{"tier_2":{"unit_price_cents":613,"minimum_quantity":5,"quantity_increment":5,"maximum_quantity":25},"tier_3":null}',
  '{"reference":"SYNTHETIC-TIER","notes":"Independent fictional package terms","identity_checked":true,"prices_checked":true,"package_rules_checked":true}',gen_random_uuid());`));
 const tierReview=await read(six.variant_id,six.batch_id);eq(tierReview.pricing.approved_pack_terms.unit_price_cents,613);eq(tierReview.pricing.approved_pack_terms.price_event_id,price.price_event_id);
 eq(tierReview.pack.base_price_cents,600);eq(tierReview.existing_catalog.unit_price_cents,600);eq(tierReview.pricing.approved_pack_terms.pricing_tier,'tier_2');
 await adapter.exec(`update public.bulk_buyer_accounts set pricing_tier='tier_3',commercial_version=commercial_version+1 where id='${account}';`);
 await deny(`${identity()}${call(six.variant_id,six.batch_id)}`,/pack_price_required/);
 await adapter.exec(`update public.bulk_buyer_accounts set pricing_tier='tier_2',commercial_version=commercial_version+1 where id='${account}';`);
 const before=await state();let calls=0;
 const {readBuyerCatalogReview}=loadProduction('lib/customer-portal/catalog-review.ts',{'./data':{getCustomerPortalSession:async()=>({client:{rpc:async(name,args)=>{
  calls++;eq(name,'read_fulfillment_buyer_catalog_review');eq(args.p_owner,owner);eq(args.p_account,account);
  return {data:await read(args.p_variant,args.p_batch)};
 }}})}});
 const typed=await readBuyerCatalogReview(owner,account,six.variant_id,six.batch_id);eq(typed.pack.units_per_pack,6);eq(typed.pricing.approved_pack_terms.unit_price_cents,613);eq(typed.existing_catalog.version,1);eq(calls,1);eq(await state(),before);
 const {BuyerCatalogReviewSchema}=loadProduction('lib/customer-portal/catalog-review-contracts.ts');ok(BuyerCatalogReviewSchema.safeParse(outReview).success);
 deep((await read(six.variant_id,six.batch_id)).pricing.approved_pack_terms,typed.pricing.approved_pack_terms);
 console.log(`Buyer catalog review: ${checks} read-only authority/source/lot/price/parent/busy/application assertions passed.`);return checks;
}
