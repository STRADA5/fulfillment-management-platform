import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {prepareReviewedCatalog} from './reviewed-catalog-helper.mjs';

// No target URL: the caller provides only its fresh disposable loopback clone.
// Standard per-package pricing only; not organization-tier or hosted acceptance.
export async function runBuyerPackCatalogContracts(adapter,here) {
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',
  outsider='cb100000-0000-4000-8000-000000000003',location='cb400000-0000-4000-8000-000000000001',membership=randomUUID();
 const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const quote=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`,parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 let checks=0,rpcCalls=0;const eq=(...v)=>{assert.equal(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;};
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 await adapter.exec(`update public.tenants set status='active' where id='${owner}';
  update public.fulfillment_provider_accounts set status='active' where id='cb900000-0000-4000-8000-000000000001';
  update app_private.organization_pricing_settings set mode='standard' where tenant_id='${owner}';
  update public.bulk_buyer_accounts set fulfillment_location_id='${location}',shipping_cents=0,tax_basis_points=0 where tenant_id='${owner}';
  insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by) values('${membership}','${owner}','${actor}','client_owner','${actor}');
  insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by)
   values('${location}','client','${membership}','manager','${actor}');`);
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`);
 const draft=parse(await adapter.exec(`${identity(actor)}select public.create_fulfillment_product_draft('${owner}',${quote({name:'Synthetic buyer pack prices',slug:'synthetic-buyer-packs',family_code:'BUYERPACK',classification:'cosmetic',requires_age_gate:false,
  packs:[1,6,10,12].map(size=>({units_per_pack:size,price_cents:size*111}))})},gen_random_uuid());`));
 const snapshot=parse(await adapter.exec(`${identity(actor)}select public.read_fulfillment_product_publication('${owner}','${draft.product_id}');`));
 await adapter.exec(`${identity(actor)}select public.mark_fulfillment_product_catalog_ready('${owner}','${draft.product_id}',${quote(snapshot)},
  '{"reference":"SYNTHETIC-BUYER-PACKS","notes":"Fictional pack and price review","identity_checked":true,"prices_checked":true,"compliance_checked":true}',gen_random_uuid());`);
 const redirects=[],invalidations=[];
 const {configureBuyerCatalogAction}=loadProduction('app/(fulfillment)/fulfillment/buyers/actions.ts',{
  '@/lib/customer-portal/data':{getCustomerPortalSession:async()=>({client:{rpc:async(name,args)=>{
   rpcCalls++;eq(name,'configure_bulk_buyer_catalog');eq(args.p_tenant,owner);
   try{return {data:await scalar(`${identity(actor)}select public.configure_bulk_buyer_catalog('${owner}',${quote(args.p_input)});`),error:null};}
   catch(error){return {data:null,error:{code:error.code}};}
  }}})},'next/cache':{revalidatePath:p=>invalidations.push(p)},'next/navigation':{redirect:url=>{redirects.push(url);throw new Error('synthetic_action_redirect');}},
 });
 const {customerLineTotal,customerQuantityValid}=loadProduction('lib/customer-portal/pricing.ts');
 const {confirmBuyerCatalogAction}=loadProduction('app/(fulfillment)/fulfillment/buyers/catalog/actions.ts',{
  '@/lib/customer-portal/data':{getCustomerPortalSession:async()=>({user:{id:actor},client:{rpc:async(name,a)=>{
   try{
    if(name==='confirm_fulfillment_buyer_catalog')return {data:parse(await adapter.exec(`${identity(actor)}select public.confirm_fulfillment_buyer_catalog('${a.p_owner}','${a.p_account}','${a.p_variant}','${a.p_batch}',${quote(a.p_snapshot)},${quote(a.p_terms)},${quote(a.p_review)},'${a.p_request}');`))};
    eq(name,'read_fulfillment_buyer_catalog_event');return {data:parse(await adapter.exec(`${identity(actor)}select public.read_fulfillment_buyer_catalog_event('${a.p_owner}','${a.p_event}');`))};
   }catch(error){return {error:{code:error.code,message:error.message}};}
  }}})},'next/cache':{revalidatePath:p=>invalidations.push(p)},
 });
 const packs=[],lines=[];let total=0;
 for(const pack of draft.variants){
  const size=pack.units_per_pack,price=size*111,discount=price-1;
  const receipt=parse(await adapter.exec(`${identity(actor)}select public.receive_fulfillment_product_packages('${owner}',null,'${location}',${quote({variant_id:pack.variant_id,receiving_reference:`BUYERPACK-${size}`,supplier_lot_number:`SUPPLIER-${size}`,package_count:5,manufactured_at:'2025-01-01',expires_at:'2099-12-31'})},gen_random_uuid());`));
  const stamp=await scalar(`select updated_at::text from public.batches where id='${receipt.batch_id}';`);
  await adapter.exec(`${identity(actor)}select public.review_fulfillment_package_quality('${owner}',null,'${location}','${receipt.receipt_id}','${stamp}',
   '{"decision":"release","package_count":5,"inspection_reference":"SYNTHETIC-BUYER-QUALITY","review_notes":"Full fictional receipt review","identity_checked":true,"condition_checked":true,"expiry_checked":true}',gen_random_uuid());`);
  const fields={tenantId:owner,accountId:account,product:`${pack.variant_id}:${receipt.batch_id}`,price:(price/100).toFixed(2),minimum:'1',increment:'1',maximum:'5',tierMinimum:'2',tierPrice:(discount/100).toFixed(2)},form=new FormData();
  for(const[k,v]of Object.entries(fields))form.set(k,v);
  const bad=new FormData();for(const[k,v]of form)bad.set(k,v);bad.append('accountId',account);
  const callsBefore=rpcCalls,auditBefore=await scalar('select count(*) from public.bulk_buyer_audit;');
  await assert.rejects(configureBuyerCatalogAction(bad),/synthetic_action_redirect/);checks++;
  eq(rpcCalls,callsBefore);eq(await scalar('select count(*) from public.bulk_buyer_audit;'),auditBefore);
  const unreachable=new FormData();for(const[k,v]of form)unreachable.set(k,v);
  for(const[k,v]of Object.entries({minimum:'2',increment:'4',maximum:'5',tierMinimum:'3',tierPrice:'1.00'}))unreachable.set(k,v);
  await assert.rejects(configureBuyerCatalogAction(unreachable),/synthetic_action_redirect/);checks++;
  eq(rpcCalls,callsBefore);eq(await scalar('select count(*) from public.bulk_buyer_audit;'),auditBefore);
  await assert.rejects(configureBuyerCatalogAction(form),/synthetic_action_redirect/);checks++;
  ok(redirects.at(-1).endsWith('error=save-failed'),'legacy registered catalog action must fail closed');
  eq(await scalar('select count(*) from public.bulk_buyer_audit;'),auditBefore);
  const prepared=await prepareReviewedCatalog(adapter,{identity:identity(actor),owner,account,variant:pack.variant_id,batch:receipt.batch_id,
   terms:{unit_price_cents:price,minimum_quantity:1,quantity_increment:1,maximum_quantity:5,price_tiers:[{minimum_quantity:2,unit_price_cents:discount}]}});
  const confirmed=await confirmBuyerCatalogAction({},prepared.form);ok(confirmed.saved);eq(confirmed.saved.catalog_version,1);
  const catalog=parse(await adapter.exec(`select to_jsonb(c) from public.bulk_buyer_catalog c where account_id='${account}' and variant_id='${pack.variant_id}';`));
  eq(catalog.unit_price_cents,price);eq(catalog.minimum_quantity,1);eq(catalog.quantity_increment,1);eq(catalog.maximum_quantity,5);eq(catalog.price_tiers[0].unit_price_cents,discount);
  eq(await scalar(`select quantity_available from public.batches where id='${receipt.batch_id}';`),'5');
  packs.push({...pack,...receipt,price,discount,form});lines.push({variant_id:pack.variant_id,batch_id:receipt.batch_id,quantity:2});total+=2*discount;
 }
 const portal=parse(await adapter.exec(`${identity(buyer)}select public.read_bulk_buyer_portal('customer-test');`));
 for(const pack of packs){const item=portal.catalog.find(row=>row.variant_id===pack.variant_id);ok(item);eq(item.sku,pack.sku);eq(item.quantity_available,5);eq(item.unit_price_cents,pack.price);
  eq(item.individual_cents,null);eq(item.kit_cents,null);eq(customerLineTotal(item,1),pack.price);eq(customerLineTotal(item,2),2*pack.discount);eq(customerQuantityValid(item,2),true);}
 const key=randomUUID(),call=`select public.submit_bulk_buyer_order('${key}','${account}',${quote(lines)},${total});`;
 await deny(`${identity(outsider)}${call}`,/42501/);
 await deny(`${identity(buyer)}select public.submit_bulk_buyer_order(gen_random_uuid(),'${account}',${quote(lines)},${total+1});`,/bulk_buyer_price_changed/);
 const order=parse(await adapter.exec(`${identity(buyer)}${call}`)).order_id;
 eq(parse(await adapter.exec(`${identity(buyer)}${call}`)).order_id,order);
 eq(await scalar(`select subtotal_cents from public.orders where id='${order}';`),String(total));
 eq(await scalar(`select hold_code from public.fulfillment_linked_orders where retail_order_id='${order}';`),'payment_review');
 eq(await scalar(`select count(*) from public.payment_transactions where order_id='${order}';`),'0');
 eq(await scalar(`select count(*) from public.order_inventory_reservations where order_id='${order}';`),'4');
 for(const pack of packs){eq(await scalar(`select quantity_available from public.batches where id='${pack.batch_id}';`),'3');
  eq(await scalar(`select quantity_on_hand from public.fulfillment_stock_balances where batch_id='${pack.batch_id}' and location_id='${location}';`),'3');
  eq(await scalar(`select quantity from public.order_inventory_reservations where order_id='${order}' and batch_id='${pack.batch_id}';`),'2');}
 await deny(`${identity(actor)}select public.read_fulfillment_packing_verification('${owner}',null,'${location}','${order}');`,/order_not_released/);
 const cancel=randomUUID();await adapter.exec(`${identity(buyer)}select public.cancel_bulk_buyer_order('${order}','${cancel}');`);
 await adapter.exec(`${identity(buyer)}select public.cancel_bulk_buyer_order('${order}','${cancel}');`);
 for(const pack of packs){eq(await scalar(`select quantity_available from public.batches where id='${pack.batch_id}';`),'5');
  eq(await scalar(`select quantity_on_hand from public.fulfillment_stock_balances where batch_id='${pack.batch_id}' and location_id='${location}';`),'5');}
 // Registration comes from the private registry, not a SKU suffix or a caller flag.
 const management=parse(await adapter.exec(`${identity(actor)}select public.read_bulk_buyer_management('${owner}');`));
 for(const pack of packs)eq(management.products.find(p=>p.variant_id===pack.variant_id&&p.batch_id===pack.batch_id).registered_pack,true);
 const legacyVariant='cb600000-0000-4000-8000-000000000001',legacyBatch='cb700000-0000-4000-8000-000000000001';
 await adapter.exec(`update public.product_variants set sku='UNREGISTERED-K6' where id='${legacyVariant}';`);
 const legacyManagement=parse(await adapter.exec(`${identity(actor)}select public.read_bulk_buyer_management('${owner}');`));
 eq(legacyManagement.products.find(p=>p.variant_id===legacyVariant).registered_pack,false);
 const legacyInput={account_id:account,variant_id:legacyVariant,batch_id:legacyBatch,unit_price_cents:1000,minimum_quantity:1,quantity_increment:1,maximum_quantity:5,price_tiers:[],active:true};
 const legacySaved=await scalar(`${identity(actor)}select public.configure_bulk_buyer_catalog('${owner}',${quote(legacyInput)});`);ok(legacySaved);
 eq(await scalar(`select unit_price_cents from public.bulk_buyer_catalog where id='${legacySaved}';`),'1000');
 const registeredInput={...legacyInput,variant_id:packs[0].variant_id,batch_id:packs[0].batch_id};
 const unchanged=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(c) order by id) from public.bulk_buyer_catalog c),
  (select count(*) from public.bulk_buyer_audit),(select count(*) from app_private.fulfillment_buyer_catalog_events),(select count(*) from public.fulfillment_access_request_receipts),
  (select jsonb_agg(to_jsonb(b) order by id) from public.batches b),(select jsonb_agg(to_jsonb(s) order by id) from public.fulfillment_stock_balances s),
  (select count(*) from public.orders),(select count(*) from public.payment_transactions));`);
 for(const extra of [{},{reviewed:true,confirmed:true,request_id:randomUUID()},{registered_pack:false}]){
  const before=await unchanged();await deny(`${identity(actor)}select public.configure_bulk_buyer_catalog('${owner}',${quote({...registeredInput,...extra})});`,/fulfillment_reviewed_catalog_confirmation_required/);eq(await unchanged(),before);
 }
 const beforeInternal=await unchanged();
 await deny(`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';select public.manage_bulk_buyer('${owner}','catalog',${quote(registeredInput)});`,/fulfillment_reviewed_catalog_confirmation_required/);eq(await unchanged(),beforeInternal);
 await deny(`${identity(actor)}select public.configure_bulk_buyer_catalog('${owner}',${quote({...registeredInput,account_id:randomUUID()})});`,/bulk_seller_access_denied/);
 for(const user of [buyer,outsider])await deny(`${identity(user)}select public.configure_bulk_buyer_catalog('${owner}',${quote(registeredInput)});`,/42501/);
 for(const role of ['authenticated','anon','service_role']){
  eq(await scalar(`select has_table_privilege('${role}','public.bulk_buyer_catalog','INSERT,UPDATE,DELETE');`),'false');
  for(const sql of ['insert into public.bulk_buyer_catalog default values','update public.bulk_buyer_catalog set active=false','delete from public.bulk_buyer_catalog'])await deny(`set role ${role};${sql};`,/42501/);
 }
 eq(await unchanged(),beforeInternal,'denied gateway and direct-table attempts leave stock/catalog/audit/orders/payments unchanged');
 eq(await scalar(`select has_function_privilege('authenticated','public.manage_bulk_buyer(uuid,text,jsonb)','EXECUTE');`),'false');
 eq(await scalar(`select has_function_privilege('authenticated','public.configure_bulk_buyer_catalog(uuid,jsonb)','EXECUTE');`),'true');
 const definitions=()=>scalar(`select jsonb_build_array(pg_get_functiondef('public.manage_bulk_buyer(uuid,text,jsonb)'::regprocedure),pg_get_functiondef('public.read_bulk_buyer_management(uuid)'::regprocedure));`);
 const beforeReapply=await definitions();await deny(readFileSync(join(here,'../migrations/20261018083000_buyer_catalog_gateway.sql'),'utf8'),/fulfillment_catalog_gateway_source_changed/);eq(await definitions(),beforeReapply,'reapplying the checked transition fails without changing definitions');
 // Existing SQL authority remains authoritative; parser hardening grants nothing.
 await adapter.exec(`update public.tenant_members set role='viewer' where tenant_id='${owner}' and user_id='${actor}';`);
 const before=await scalar('select count(*) from public.bulk_buyer_audit;');
 await assert.rejects(configureBuyerCatalogAction(packs[0].form),/synthetic_action_redirect/);checks++;
 ok(redirects.at(-1).endsWith('error=save-failed'));eq(await scalar('select count(*) from public.bulk_buyer_audit;'),before);
 eq(invalidations.filter(p=>p==='/order').length,9); // four reviewed saves plus five denied legacy back() calls
 console.log(`Buyer pack catalog: ${checks} production-action/standard-price/unpaid-reservation assertions passed.`);return checks;
}
