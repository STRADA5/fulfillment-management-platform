import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {prepareReviewedCatalog} from './reviewed-catalog-helper.mjs';

// A new native loopback clone only. Never a hosted URL or real catalog row.
export async function runRegisteredPackTierCheckoutContracts(adapter,here) {
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',outsider='cb100000-0000-4000-8000-000000000003',location='cb400000-0000-4000-8000-000000000001',membership=randomUUID();
 const identity=(user=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const quote=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`,parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 await adapter.exec(`update public.tenants set status='active' where id='${owner}';
  update public.fulfillment_provider_accounts set status='active' where id='cb900000-0000-4000-8000-000000000001';
  update app_private.organization_pricing_settings set mode='organization_tier' where tenant_id='${owner}';
  update public.bulk_buyer_accounts set fulfillment_location_id='${location}',shipping_cents=0,tax_basis_points=0,pricing_tier='tier_2' where tenant_id='${owner}';
  insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by) values('${membership}','${owner}','${actor}','client_owner','${actor}');
  insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by) values('${location}','client','${membership}','manager','${actor}');`);
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`),prices={1:137,6:613,10:983,12:1117};
 const draft=parse(await adapter.exec(`${identity()}select public.create_fulfillment_product_draft('${owner}',${quote({name:'Synthetic exact tier packs',slug:'synthetic-exact-tier-packs',family_code:'EXACTTIER',classification:'cosmetic',requires_age_gate:false,packs:[1,6,10,12].map(size=>({units_per_pack:size,price_cents:size*100}))})},gen_random_uuid());`));
 await deny(`update public.products set status='active',public_visible=true where id='${draft.product_id}';`,/pack_tier_publication_required/);
 eq(await scalar(`select status||':'||public_visible from public.products where id='${draft.product_id}';`),'draft:false');
 const terms=size=>({tier_2:{unit_price_cents:prices[size],minimum_quantity:5,quantity_increment:5,maximum_quantity:25},tier_3:null});
 const approved=[];
 for(const pack of draft.variants){
  const snapshot=parse(await adapter.exec(`${identity()}select public.read_fulfillment_pack_tier_price_review('${owner}','${pack.variant_id}');`));
  const result=parse(await adapter.exec(`${identity()}select public.approve_fulfillment_pack_tier_price('${owner}','${pack.variant_id}',${quote(snapshot)},${quote(terms(pack.units_per_pack))},
   '{"reference":"SYNTHETIC-EXACT-TIER","notes":"Fictional package price, same-product order quantities","identity_checked":true,"prices_checked":true,"package_rules_checked":true}',gen_random_uuid());`));
  eq(result.terms.tier_3,null);approved.push({...pack,event:result.price_event_id});
 }
 const publication=parse(await adapter.exec(`${identity()}select public.read_fulfillment_product_publication('${owner}','${draft.product_id}');`));
 eq(publication.pricing_mode,'organization_tier');eq(publication.packs.length,4);
 for(const pack of approved){const reviewed=publication.packs.find(p=>p.variant_id===pack.variant_id);eq(reviewed.approved_pack_pricing.price_event_id,pack.event);eq(reviewed.approved_pack_pricing.tier_2.unit_price_cents,prices[pack.units_per_pack]);eq(reviewed.approved_pack_pricing.tier_3,null);}
 const publicationKey=randomUUID(),publish=`select public.mark_fulfillment_product_catalog_ready('${owner}','${draft.product_id}',${quote(publication)},'{"reference":"SYNTHETIC-TIER-PUBLICATION","notes":"Exact all-pack Tier 2 and absent Tier 3 review","identity_checked":true,"prices_checked":true,"compliance_checked":true}','${publicationKey}');`;
 const published=parse(await adapter.exec(`${identity()}${publish}`));eq(published.status,'product_catalog_ready');eq(parse(await adapter.exec(`${identity()}${publish}`)).publication_event_id,published.publication_event_id);
 await deny(`update public.products set classification='supplement' where id='${draft.product_id}';`,/pack_tier_metadata_review_required/);
 await deny(`update public.product_variants set price_cents=price_cents+1 where product_id='${draft.product_id}';`,/pack_tier_metadata_review_required/);
 // The old price table can contain contradictory data; it must never price a registered package.
 for(const pack of approved)await adapter.exec(`insert into public.pos_organization_tier_prices(tenant_id,sku,source_code,tier_2_individual_cents,tier_2_kit_cents,tier_3_individual_cents,tier_3_kit_cents)
  values('${owner}','${pack.sku}','SYNTHETIC-LEGACY-POISON',99999,1,88888,2);`);
 const packs=[];
 for(const pack of approved){
  const receipt=parse(await adapter.exec(`${identity()}select public.receive_fulfillment_product_packages('${owner}',null,'${location}',${quote({variant_id:pack.variant_id,receiving_reference:`EXACTTIER-${pack.units_per_pack}`,supplier_lot_number:`SUPPLIER-${pack.units_per_pack}`,package_count:30,manufactured_at:'2025-01-01',expires_at:'2099-12-31'})},gen_random_uuid());`));
  const stamp=await scalar(`select updated_at::text from public.batches where id='${receipt.batch_id}';`);
  await adapter.exec(`${identity()}select public.review_fulfillment_package_quality('${owner}',null,'${location}','${receipt.receipt_id}','${stamp}',
   '{"decision":"release","package_count":30,"inspection_reference":"SYNTHETIC-TIER-QUALITY","review_notes":"Fictional full receipt review","identity_checked":true,"condition_checked":true,"expiry_checked":true}',gen_random_uuid());`);
  const input={account_id:account,variant_id:pack.variant_id,batch_id:receipt.batch_id,...terms(pack.units_per_pack).tier_2,price_tiers:[],active:true};
  await deny(`${identity()}select public.configure_bulk_buyer_catalog('${owner}',${quote(input)});`,/fulfillment_reviewed_catalog_confirmation_required/);
  const exact={...terms(pack.units_per_pack).tier_2,price_tiers:[]};
  for(const patch of [{unit_price_cents:1},{minimum_quantity:1},{quantity_increment:1},{maximum_quantity:30},{price_tiers:[{minimum_quantity:10,unit_price_cents:1}]}]){
   const prepared=await prepareReviewedCatalog(adapter,{identity:identity(),owner,account,variant:pack.variant_id,batch:receipt.batch_id,terms:{...exact,...patch}});
   await deny(`${identity()}${prepared.sql}`,/fulfillment_catalog_confirmation_pack_price_required/);
  }
  const prepared=await prepareReviewedCatalog(adapter,{identity:identity(),owner,account,variant:pack.variant_id,batch:receipt.batch_id,terms:exact});
  await adapter.exec(`${identity()}${prepared.sql}`);
  eq(await scalar(`select pack_price_event_id from public.bulk_buyer_catalog where account_id='${account}' and variant_id='${pack.variant_id}';`),pack.event);
  eq(await scalar(`select quantity_available from public.batches where id='${receipt.batch_id}';`),'30');
  packs.push({...pack,...receipt,input});
 }
 const read=async()=>parse(await adapter.exec(`${identity(buyer)}select public.read_bulk_buyer_portal('customer-test','${account}');`));
 const {CustomerPortalSchema}=loadProduction('lib/customer-portal/contracts.ts'),{customerLineTotal,customerQuantityValid}=loadProduction('lib/customer-portal/pricing.ts');
 const portal=await read();eq(CustomerPortalSchema.safeParse(portal).success,true);
 for(const pack of packs){const item=portal.catalog.find(p=>p.variant_id===pack.variant_id);ok(item);eq(item.unit_price_cents,prices[pack.units_per_pack]);eq(item.minimum_quantity,5);eq(item.quantity_increment,5);eq(item.maximum_quantity,25);eq(item.quantity_available,30);eq(item.individual_cents,null);eq(item.kit_cents,null);eq(item.price_tiers.length,0);eq(customerLineTotal(item,10),prices[pack.units_per_pack]*10);eq(customerQuantityValid(item,6),false);eq(customerQuantityValid(item,10),true);}
 const lines=packs.map(p=>({variant_id:p.variant_id,batch_id:p.batch_id,quantity:10})),total=Object.values(prices).reduce((sum,p)=>sum+10*p,0),key=randomUUID();
 const call=(request=key,value=total,inputLines=lines)=>`select public.submit_bulk_buyer_order('${request}','${account}',${quote(inputLines)},${value});`;
 await deny(`${identity(outsider)}${call()}`,/42501/);
 await deny(`${identity(buyer)}${call(randomUUID(),total+1)}`,/price_changed/);
 await deny(`${identity(buyer)}${call(randomUUID(),total,lines.map((p,i)=>i===0?{...p,quantity:6}:p))}`,/stock_or_quantity_invalid/);
 await adapter.exec(`${identity(buyer)}select public.register_customer_order_intent('${account}','${key}',${quote({lines,expected_total:total,notes:null,portal:'customer-test'})});`);
 const order=parse(await adapter.exec(`${identity(buyer)}${call()}`)).order_id;eq(parse(await adapter.exec(`${identity(buyer)}${call()}`)).order_id,order);
 // Confirmation must accept the real registered-pack metadata, not treat a
 // successfully committed Tier 2 kit order as unverified legacy line syntax.
 const confirmation=parse(await adapter.exec(`${identity(buyer)}select public.read_customer_order_confirmation('${account}','${key}');`));
 const {CustomerOrderConfirmationReadSchema}=loadProduction('lib/customer-portal/order-confirmation-contracts.ts');ok(CustomerOrderConfirmationReadSchema.safeParse(confirmation).success);
 for(const line of confirmation.confirmation.payload.lines){eq(line.pricing_basis,'registered_pack_tier');eq(line.total_cents,line.quantity*line.unit_price_cents);}
 const invalidations=[],session=async()=>({user:{id:buyer},client:{rpc:async(name,args)=>name==='submit_bulk_buyer_order'?{data:parse(await adapter.exec(`${identity(buyer)}${call(args.p_request,args.p_expected_total,args.p_lines)}`))}:{data:parse(await adapter.exec(`${identity(buyer)}select public.${name==='read_customer_order_intent'?'read_customer_order_intent':'read_customer_order_confirmation'}('${args.p_account}','${args.p_request}');`))}}});
 const {confirmCustomerOrderAction}=loadProduction('app/order/confirmation-actions.ts',{'@/lib/customer-portal/data':{getCustomerPortalSession:session},'./data':{getCustomerPortalSession:session},'next/cache':{revalidatePath:p=>invalidations.push(p)}}),f=new FormData();
 for(const[k,v]of Object.entries({actorId:buyer,accountId:account,requestId:key,portal:'customer-test',expectedTotal:String(total),lines:JSON.stringify(lines)}))f.set(k,v);
 const confirmed=await confirmCustomerOrderAction({},f);ok(confirmed.saved,confirmed.error);eq(confirmed.saved.order_id,order);eq(invalidations.length,2);
 eq(await scalar(`select total_cents from public.orders where id='${order}';`),String(total));eq(await scalar(`select count(*) from public.payment_transactions where order_id='${order}';`),'0');
 eq(await scalar(`select hold_code from public.fulfillment_linked_orders where retail_order_id='${order}';`),'payment_review');
 const evidence=parse(await adapter.exec(`select request_payload from public.bulk_buyer_orders where order_id='${order}';`));
 for(const pack of packs){eq(await scalar(`select quantity_available from public.batches where id='${pack.batch_id}';`),'20');eq(await scalar(`select quantity_on_hand from public.fulfillment_stock_balances where batch_id='${pack.batch_id}' and location_id='${location}';`),'20');eq(await scalar(`select quantity from public.order_inventory_reservations where order_id='${order}' and batch_id='${pack.batch_id}';`),'10');
  const line=evidence.lines.find(p=>p.variant_id===pack.variant_id);eq(line.pack_price_event_id,pack.event);eq(line.pricing_tier,'tier_2');eq(line.pricing_basis,'registered_pack_tier');eq(line.total_cents,prices[pack.units_per_pack]*10);}
 await deny(`${identity()}select public.read_fulfillment_packing_verification('${owner}',null,'${location}','${order}');`,/order_not_released/);
 const cancel=randomUUID();await adapter.exec(`${identity(buyer)}select public.cancel_bulk_buyer_order('${order}','${cancel}');`);await adapter.exec(`${identity(buyer)}select public.cancel_bulk_buyer_order('${order}','${cancel}');`);
 for(const pack of packs)eq(await scalar(`select quantity_available from public.batches where id='${pack.batch_id}';`),'30');
 // Actual registered-pack concurrency: a retry must reserve once, and two new
 // requests for twenty of thirty available packages cannot both succeed.
 const racePack=packs.find(p=>p.units_per_pack===6),raceLines=[{variant_id:racePack.variant_id,batch_id:racePack.batch_id,quantity:20}],raceTotal=20*prices[6];
 const sameKey=randomUUID(),sameCall=call(sameKey,raceTotal,raceLines);
 const same=await Promise.all([adapter.spawnSql(`${identity(buyer)}${sameCall}`).done,adapter.spawnSql(`${identity(buyer)}${sameCall}`).done]);
 for(const r of same)eq(r.status,0,r.stderr);eq(parse(same[0].stdout).order_id,parse(same[1].stdout).order_id);
 eq(await scalar(`select quantity_available from public.batches where id='${racePack.batch_id}';`),'10');
 await adapter.exec(`${identity(buyer)}select public.cancel_bulk_buyer_order('${parse(same[0].stdout).order_id}',gen_random_uuid());`);
 eq(await scalar(`select quantity_available from public.batches where id='${racePack.batch_id}';`),'30');
 const competing=await Promise.all([1,2].map(()=>adapter.spawnSql(`${identity(buyer)}${call(randomUUID(),raceTotal,raceLines)}`).done));
 eq(competing.filter(r=>r.status===0).length,1);eq(competing.filter(r=>r.status===1).length,1);
 eq(/stock_or_quantity_invalid/.test(competing.find(r=>r.status===1).stderr),true);
 eq(await scalar(`select quantity_available from public.batches where id='${racePack.batch_id}';`),'10');
 await adapter.exec(`${identity(buyer)}select public.cancel_bulk_buyer_order('${parse(competing.find(r=>r.status===0).stdout).order_id}',gen_random_uuid());`);
 eq(await scalar(`select quantity_available from public.batches where id='${racePack.batch_id}';`),'30');
 // Tier 3 is not substituted, even with contradictory positive legacy prices present.
 await adapter.exec(`update public.bulk_buyer_accounts set pricing_tier='tier_3' where id='${account}';`);
 eq((await read()).catalog.filter(p=>packs.some(pack=>pack.variant_id===p.variant_id)).length,0);
 await deny(`${identity(buyer)}${call(randomUUID())}`,/bulk_buyer_pricing_required/);
 await deny(`${identity()}select public.configure_bulk_buyer_catalog('${owner}',${quote(packs[0].input)});`,/fulfillment_reviewed_catalog_confirmation_required/);
 await deny(`${identity()}select public.read_fulfillment_buyer_catalog_review('${owner}','${account}','${packs[0].variant_id}','${packs[0].batch_id}');`,/fulfillment_catalog_review_pack_price_required/);
 await adapter.exec(`update public.bulk_buyer_accounts set pricing_tier='tier_2' where id='${account}';`);
 // A changed approval or basis fails closed instead of silently using standard prices.
 const approval=await scalar(`select approval_reference from app_private.organization_pricing_settings where tenant_id='${owner}';`);
 await adapter.exec(`update app_private.organization_pricing_settings set approval_reference='SYNTHETIC-CHANGED-APPROVAL' where tenant_id='${owner}';`);
 eq((await read()).catalog.filter(p=>packs.some(pack=>pack.variant_id===p.variant_id)).length,0);await deny(`${identity(buyer)}${call(randomUUID())}`,/bulk_buyer_pricing_required/);
 await adapter.exec(`update app_private.organization_pricing_settings set approval_reference='${approval.replaceAll("'","''")}',mode='standard' where tenant_id='${owner}';`);
 eq((await read()).catalog.filter(p=>packs.some(pack=>pack.variant_id===p.variant_id)).length,0);await deny(`${identity(buyer)}${call(randomUUID())}`,/bulk_buyer_pricing_required/);
 await adapter.exec(`update app_private.organization_pricing_settings set mode='organization_tier' where tenant_id='${owner}';`);
 // Separately supplied fictional Tier 3 has its own price and quantity policy.
 // Nothing is copied into the four deliberately Tier-2-only products above.
 const thirdDraft=parse(await adapter.exec(`${identity()}select public.create_fulfillment_product_draft('${owner}',${quote({name:'Synthetic separately priced Tier 3',slug:'synthetic-separate-tier-three',family_code:'SEPARATETIER',classification:'cosmetic',requires_age_gate:false,packs:[{units_per_pack:6,price_cents:555}]})},gen_random_uuid());`)),thirdVariant=thirdDraft.variants[0].variant_id;
 const thirdSnapshot=parse(await adapter.exec(`${identity()}select public.read_fulfillment_pack_tier_price_review('${owner}','${thirdVariant}');`));
 const thirdTerms={tier_2:{unit_price_cents:713,minimum_quantity:5,quantity_increment:5,maximum_quantity:25},tier_3:{unit_price_cents:699,minimum_quantity:2,quantity_increment:2,maximum_quantity:8}};
 await adapter.exec(`${identity()}select public.approve_fulfillment_pack_tier_price('${owner}','${thirdVariant}',${quote(thirdSnapshot)},${quote(thirdTerms)},
  '{"reference":"SYNTHETIC-SEPARATE-TIER","notes":"Two explicitly supplied fictional tier policies","identity_checked":true,"prices_checked":true,"package_rules_checked":true}',gen_random_uuid());`);
 const thirdPublication=parse(await adapter.exec(`${identity()}select public.read_fulfillment_product_publication('${owner}','${thirdDraft.product_id}');`));
 await adapter.exec(`${identity()}select public.mark_fulfillment_product_catalog_ready('${owner}','${thirdDraft.product_id}',${quote(thirdPublication)},
  '{"reference":"SYNTHETIC-SEPARATE-PUBLICATION","notes":"Explicit fictional two-tier review","identity_checked":true,"prices_checked":true,"compliance_checked":true}',gen_random_uuid());`);
 const thirdReceipt=parse(await adapter.exec(`${identity()}select public.receive_fulfillment_product_packages('${owner}',null,'${location}',${quote({variant_id:thirdVariant,receiving_reference:'SYNTHETIC-SEPARATE-TIER',supplier_lot_number:'SUPPLIER-SEPARATE-TIER',package_count:10,manufactured_at:'2025-01-01',expires_at:'2099-12-31'})},gen_random_uuid());`));
 const thirdStamp=await scalar(`select updated_at::text from public.batches where id='${thirdReceipt.batch_id}';`);
 await adapter.exec(`${identity()}select public.review_fulfillment_package_quality('${owner}',null,'${location}','${thirdReceipt.receipt_id}','${thirdStamp}',
  '{"decision":"release","package_count":10,"inspection_reference":"SYNTHETIC-SEPARATE-QUALITY","review_notes":"Fictional complete receipt review","identity_checked":true,"condition_checked":true,"expiry_checked":true}',gen_random_uuid());`);
 await adapter.exec(`update public.bulk_buyer_accounts set pricing_tier='tier_3' where id='${account}';`);
 const thirdCatalog=await prepareReviewedCatalog(adapter,{identity:identity(),owner,account,variant:thirdVariant,batch:thirdReceipt.batch_id,terms:{...thirdTerms.tier_3,price_tiers:[]}});
 await adapter.exec(`${identity()}${thirdCatalog.sql}`);
 const thirdItem=(await read()).catalog.find(p=>p.variant_id===thirdVariant);ok(thirdItem);eq(thirdItem.unit_price_cents,699);eq(thirdItem.minimum_quantity,2);eq(thirdItem.quantity_increment,2);eq(thirdItem.maximum_quantity,8);eq(customerLineTotal(thirdItem,2),1398);eq(customerQuantityValid(thirdItem,5),false);
 eq((await read()).catalog.filter(p=>packs.some(pack=>pack.variant_id===p.variant_id)).length,0);
 const thirdOrder=parse(await adapter.exec(`${identity(buyer)}${call(randomUUID(),1398,[{variant_id:thirdVariant,batch_id:thirdReceipt.batch_id,quantity:2}])}`)).order_id;
 eq(await scalar(`select total_cents from public.orders where id='${thirdOrder}';`),'1398');eq(await scalar(`select quantity_available from public.batches where id='${thirdReceipt.batch_id}';`),'8');
 await adapter.exec(`${identity(buyer)}select public.cancel_bulk_buyer_order('${thirdOrder}',gen_random_uuid());`);
 eq(await scalar(`select quantity_available from public.batches where id='${thirdReceipt.batch_id}';`),'10');
 await adapter.exec(`update public.bulk_buyer_accounts set pricing_tier='tier_2' where id='${account}';`);
 // Catalog and legacy manager paths use the same server-side price binding.
 const bad={...packs[0].input,unit_price_cents:1};
 await deny(`${identity()}select public.manage_bulk_buyer('${owner}','catalog',${quote(bad)});`,/42501: permission denied for function manage_bulk_buyer/);
 // The wrapper's internal manager entry also refuses a registered direct upsert.
 // This does not grant browser execution of manage or restrict privileged SQL.
 await deny(`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';
  select public.manage_bulk_buyer('${owner}','catalog',${quote(bad)});`,/fulfillment_reviewed_catalog_confirmation_required/);
 // The independent table-level exact-price guard remains intact for maintenance.
 await deny(`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';update public.bulk_buyer_catalog set unit_price_cents=1 where account_id='${account}' and variant_id='${packs[0].variant_id}';`,/pack_tier_catalog_review_required/);
 await adapter.withHeldSql(`select id from public.products where id='${draft.product_id}' for update`,async()=>{
  await deny(`${identity(buyer)}${call(randomUUID())}`,/40001: fulfillment_pack_tier_busy/);
 });
 for(const pack of packs)eq(await scalar(`select quantity_available from public.batches where id='${pack.batch_id}';`),'30');
 // The legacy staff POS must not quote package counts using ten-unit prices,
 // even though contradictory legacy rows exist for these exact registered SKUs.
 await adapter.exec(`update public.tenants set sales_tax_enabled=true,sales_tax_rate_millionths=100000 where id='${owner}';`);
 await adapter.exec(`${identity()}select public.configure_pos_tax_coverage('${owner}','NV','active',null,gen_random_uuid());`);
 const register=parse(await adapter.exec(`${identity()}select public.create_pos_register('${owner}','${location}','EXACTTIER-POS','Synthetic tier register',true,gen_random_uuid());`)).register_id;
 await adapter.exec(`${identity()}select public.assign_pos_register('${register}','${membership}','manager','active',null,gen_random_uuid());`);
 const quoteKey=randomUUID(),quoteCount=await scalar('select count(*) from public.pos_quotes;');
 await deny(`${identity()}select public.pos_quote_v3('${owner}','${register}','${location}','local_handover','US','NV',
  ${quote([{variant_id:packs[0].variant_id,batch_id:packs[0].batch_id,quantity:10}])},0,'{"name":"Synthetic buyer"}','${account}','${quoteKey}');`,/registered_pack_tier_purchase_only/);
 eq(await scalar('select count(*) from public.pos_quotes;'),quoteCount);
 eq(await scalar(`select count(*) from public.fulfillment_access_request_receipts where request_id='${quoteKey}';`),'0');
 eq(await scalar(`select quantity_available from public.batches where id='${packs[0].batch_id}';`),'30');
 await deny(`insert into public.pos_sale_lines(variant_id) values('${packs[0].variant_id}');`,/registered_pack_tier_purchase_only/);
 for(const role of ['authenticated','anon','service_role'])
  eq(await scalar(`select has_function_privilege('${role}','app_private.registered_pack_tier_price(uuid,uuid,text,boolean)','EXECUTE');`),'false');
 await adapter.exec(`update public.tenant_members set role='viewer' where tenant_id='${owner}' and user_id='${actor}';`);
 await deny(`${identity()}select public.configure_bulk_buyer_catalog('${owner}',${quote(packs[0].input)});`,/42501/);
 eq(await scalar(`select count(*) from app_private.fulfillment_pack_tier_price_events where owner_tenant_id='${owner}';`),'5');
 console.log(`Registered pack tier checkout: ${checks} publication/exact-price/no-fallback/package-reservation/unpaid/cancellation assertions passed.`);return checks;
}
