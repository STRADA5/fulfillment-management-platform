// Real local fixture shared by PGlite and native PostgreSQL. No target URL is accepted.
import {readFileSync,readdirSync} from 'node:fs';
import {seedWarehouseFixture} from './warehouse-fixture.mjs';
import {id} from './pos-processor-fixture.mjs';
export async function seedWarehousePackingFixture(db){
 let sequence=40000;
 const value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value,root=()=>db.exec('reset role');
 const actor=async user=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:'authenticated'})]);};
 const f=await seedWarehouseFixture(db,{booking:true});await root();
 for(const name of readdirSync(new URL('../../migrations/',import.meta.url)).filter(n=>n>'20261018093000_buyer_catalog_parent_safety.sql'&&n<='20261020113000_packing_registration_gateway.sql'&&n.endsWith('.sql')).sort())await db.exec(readFileSync(new URL('../../migrations/'+name,import.meta.url),'utf8'));
 await db.exec(readFileSync(new URL('../../proposed-warehouse-packing-handoff.sql',import.meta.url),'utf8'));
 await db.query("insert into public.profiles(id,display_name) values($1,'Synthetic warehouse owner')",[f.owner]);
 await db.query("insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values($1,$2,'owner','active','tenant')",[f.tenant,f.owner]);
 await db.query("insert into public.bulk_buyer_portals(tenant_id,slug,name) values($1,'synthetic-packing','Synthetic packing')",[f.tenant]);
 await db.query('insert into public.bulk_warehouse_members(tenant_id,user_id) values($1,$2)',[f.tenant,f.owner]);
 await db.query("insert into public.fulfillment_provider_members(id,provider_id,user_id,role,created_by) values($1,$2,$3,'provider_manager',$3)",[id(sequence++),f.provider,f.owner]);
 const member=await value('select id value from public.fulfillment_provider_members where provider_id=$1 and user_id=$2',[f.provider,f.owner]);
 await db.query("insert into public.fulfillment_location_assignments(location_id,membership_scope,provider_membership_id,role,created_by) values($1,'provider',$2,'manager',$3)",[f.near,member,f.owner]);
 const relation=id(sequence++);await db.query("insert into public.fulfillment_client_relationships(id,provider_id,client_tenant_id,status,requested_by) values($1,$2,$3,'active',$4)",[relation,f.provider,f.tenant,f.owner]);
 await db.query("insert into public.fulfillment_client_services(relationship_id,service_key,status) values($1,'fulfillment','enabled')",[relation]);
 await actor(f.owner);
 const draft=await value('select public.create_fulfillment_product_draft($1,$2,$3) value',[f.tenant,JSON.stringify({name:'Synthetic packing product',slug:'synthetic-packing-product',family_code:'WHP',classification:'cosmetic',requires_age_gate:false,packs:[{units_per_pack:1,price_cents:1000}]}),id(sequence++)]);
 const pack=draft.variants[0];
 const received=await value('select public.receive_fulfillment_product_packages($1,$2,$3,$4,$5) value',[f.tenant,f.provider,f.near,JSON.stringify({variant_id:pack.variant_id,receiving_reference:'WAREHOUSE-PACKING-SYNTHETIC',supplier_lot_number:'SYNTHETIC-PACK-LOT',package_count:3,manufactured_at:'2025-01-01',expires_at:'2099-12-31'}),id(sequence++)]);
 await root();const stamp=await value('select updated_at::text value from public.batches where id=$1',[received.batch_id]);await actor(f.owner);
 await value('select public.review_fulfillment_package_quality($1,$2,$3,$4,$5,$6,$7) value',[f.tenant,f.provider,f.near,received.receipt_id,stamp,JSON.stringify({decision:'release',package_count:3,inspection_reference:'SYNTHETIC-ONLY',review_notes:'Fictional receiving check',identity_checked:true,condition_checked:true,expiry_checked:true}),id(sequence++)]);
 await root();await db.query("update public.products set status='active' where id=$1",[draft.product_id]);await db.query("update public.product_variants set status='active' where id=$1",[pack.variant_id]);
 const order=id(sequence++),item=id(sequence++);await db.query("insert into public.orders(id,tenant_id,order_number,status,payment_status,subtotal_cents,total_cents,shipping_address) values($1,$2,'SYNTHETIC-WH-PACK','awaiting_payment','pending',3000,3000,'{\"postal_code\":\"30046\",\"country\":\"US\"}')",[order,f.tenant]);
 const sku=await value('select sku value from public.product_variants where id=$1',[pack.variant_id]);
 await db.query("insert into public.order_items(id,tenant_id,order_id,product_id,variant_id,product_name,sku,quantity,unit_price_cents,total_cents) values($1,$2,$3,$4,$5,'Synthetic packing product',$6,3,1000,3000)",[item,f.tenant,order,draft.product_id,pack.variant_id,sku]);
 await actor(f.owner);const review=await value('select public.preview_fulfillment_warehouse_booking($1,$2,$3) value',[f.tenant,order,f.near]);
 const held=await value('select public.reserve_fulfillment_warehouse_booking($1,$2,$3,$4,$5) value',[f.tenant,order,f.near,JSON.stringify(review),id(sequence++)]);
 // A separate explicitly fictional live merchant tests the production-mode gate.
 // The existing POS test provider and its default remain unchanged.
 await root();const warehousePaymentProvider=id(sequence++),warehousePaymentAccount='acct_SyntheticWarehouseLive';
 // This is an explicit fixture precondition, not a merchant-registration success stub.
 await db.query("insert into public.payment_providers(id,tenant_id,provider_type,display_name,status,external_account_id,environment,onboarding_status,health_status,is_default,config_public,config_secret_ref) values($1,$2,'stripe_direct','Fictional live warehouse merchant','active',$3,'live','connected','healthy',false,'{\"liveDirectMode\":true,\"merchantAccountVerified\":true,\"webhookVerified\":true}','synthetic-only:warehouse-live')",[warehousePaymentProvider,f.tenant,warehousePaymentAccount]);await actor(f.owner);

 async function settle(){await root();
 const tx=id(sequence++);await db.query("insert into public.payment_transactions(id,tenant_id,order_id,provider_id,provider_type,external_id,status,amount_cents) values($1,$2,$3,$4,'stripe_direct','pi_SyntheticWarehouse','pending',3000)",[tx,f.tenant,order,warehousePaymentProvider]);
 await db.exec('set role service_role');await db.query("select set_config('request.jwt.claim.role','service_role',false),set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");
 await db.query("select * from public.process_verified_payment_webhook('stripe_direct','pi_SyntheticWarehouse','evt_SyntheticWarehouse','payment_intent.succeeded','paid','{}',$1,$2,$3,$4,$5,3000,'USD',repeat('a',64))",[f.tenant,order,tx,warehousePaymentProvider,warehousePaymentAccount]);

 await actor(f.owner);return tx;
 }
 return{...f,relation,received,order,item,held,member,settle,warehousePaymentProvider,warehousePaymentAccount};
}
