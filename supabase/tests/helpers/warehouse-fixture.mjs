import {readFileSync,readdirSync} from 'node:fs';
import {seedProcessorFixture,id} from './pos-processor-fixture.mjs';
export async function seedWarehouseFixture(db,{booking=false}={}){
 let sequence=9000;const root=()=>db.exec('reset role');
 const baselineSql=readFileSync(new URL('../../migrations/20261015002504_standalone_fulfillment_extraction.sql',import.meta.url),'utf8');
 // Install the actual package/quality/catalog safety chain before seeding.
 // No replacement safety functions or successful provider stubs are used.
 const featureNames=readdirSync(new URL('../../migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')&&!n.endsWith('_standalone_fulfillment_extraction.sql')&&n<='20261018093000_buyer_catalog_parent_safety.sql').sort();
 const f=await seedProcessorFixture({query:(sql,args)=>db.query(sql,args),exec:async sql=>{await db.exec(sql);if(sql===baselineSql)for(const name of featureNames)await db.exec(readFileSync(new URL('../../migrations/'+name,import.meta.url),'utf8'));}});
 await root();
 // Mirror standalone Main: pgcrypto has no public.digest wrapper. The real
 // warehouse fingerprint must work with the extension in its actual namespace.
 await db.exec('create schema if not exists extensions; create extension if not exists pgcrypto; alter extension pgcrypto set schema extensions');
 await db.exec(readFileSync(new URL('../../proposed-warehouse-route-preview.sql',import.meta.url),'utf8'));
 if(booking){for(const file of ['proposed-warehouse-booking-review.sql','proposed-warehouse-booking.sql'])await db.exec(readFileSync(new URL('../../'+file,import.meta.url),'utf8'));}
 const provider=id(1000),external=id(1001),near=id(1002),far=id(1003),third=id(1004),nearBatch=id(1010),farBatch=id(1011),thirdBatch=id(1012),order=id(1020),item=id(1021),relation=id(1030);
 for(const[p,t]of[[provider,f.tenant],[external,f.otherTenant]]){
  await db.query("insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status,created_by) values($1,$2,'internal','active',$3)",[p,t,f.owner]);
  await db.query("insert into public.fulfillment_provider_services(provider_id,service_key,status) values($1,'fulfillment','enabled')",[p]);
  await db.query("insert into public.fulfillment_provider_software_entitlements(provider_id,status) values($1,'active')",[p]);
 }
 for(const[location,p,postal,batch,quantity]of[[near,provider,'30046',nearBatch,5],[far,provider,'32401',farBatch,10],[third,external,'30045',thirdBatch,10]]){
  const address=id(sequence++);await db.query("insert into public.fulfillment_location_addresses(id,name,line1,city,region,postal_code) values($1,'Synthetic warehouse','10 Example Road','Example','GA',$2)",[address,postal]);
  await db.query("insert into public.fulfillment_locations(id,provider_id,kind,code,name,timezone,address_id,created_by) values($1,$2,'warehouse',$3,'Synthetic warehouse','America/New_York',$4,$5)",[location,p,'LOC-'+sequence++,address,f.owner]);
  await db.query("insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available,expires_at) values($1,$2,$3,$4,$5,'available',$6,$6,'2099-01-01')",[batch,f.tenant,f.product,f.variant,'LOT-'+sequence++,quantity]);
  await db.query("select app_private.apply_fulfillment_stock_delta($1,$2,$3,$4,$5,'opening_balance','batch',$4,$6,$7)",[f.tenant,p,location,batch,quantity,id(sequence++),f.owner]);
 }
 await db.query("insert into public.fulfillment_client_relationships(id,provider_id,client_tenant_id,status,requested_by) values($1,$2,$3,'active',$4)",[relation,external,f.tenant,f.owner]);
 await db.query("insert into public.fulfillment_client_services(relationship_id,service_key,status) values($1,'fulfillment','enabled')",[relation]);
 await db.query("insert into public.orders(id,tenant_id,order_number,status,payment_status,subtotal_cents,total_cents,shipping_address) values($1,$2,'SYNTHETIC-ROUTE','awaiting_payment','pending',3000,3000,$3)",[order,f.tenant,JSON.stringify({postal_code:'30046',country:'US'})]);
 await db.query("insert into public.order_items(id,tenant_id,order_id,product_id,variant_id,product_name,quantity,unit_price_cents,total_cents) values($1,$2,$3,$4,$5,'Synthetic item',3,1000,3000)",[item,f.tenant,order,f.product,f.variant]);
 const secondVariant=id(1050),secondItem=id(1051);
 await db.query("insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents,status) values($1,$2,$3,'SECOND','Second item',1000,'active')",[secondVariant,f.tenant,f.product]);
 for(const[location,p,quantity]of[[far,provider,5],[third,external,1]]){
  const batch=id(sequence++);await db.query("insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available) values($1,$2,$3,$4,$5,'available',$6,$6)",[batch,f.tenant,f.product,secondVariant,'SECOND-'+sequence++,quantity]);
  await db.query("select app_private.apply_fulfillment_stock_delta($1,$2,$3,$4,$5,'opening_balance','batch',$4,$6,$7)",[f.tenant,p,location,batch,quantity,id(sequence++),f.owner]);
 }
 return{...f,provider,external,near,far,third,nearBatch,farBatch,thirdBatch,order,item,relation,secondVariant,secondItem};
}
