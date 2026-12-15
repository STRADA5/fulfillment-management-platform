// Fictional company data in disposable local PostgreSQL; no supplied URL or key.
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync,readdirSync} from 'node:fs';
assert.equal(process.argv.length,2);
const db=new PGlite({extensions:{pgcrypto}}),id=n=>`fab70000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [owner,manager,seller,sales,other,client,provider,buyer,book]=[1,2,3,4,5,6,7,8,9].map(id);
let checks=0;const check=(v,m)=>{assert.ok(v,m);checks++;};
const value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value;
const actor=async user=>{await db.exec('reset role;set role authenticated');await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:'authenticated'})]);};
const root=()=>db.exec('reset role');
const denied=async(fn,code)=>{await assert.rejects(fn,e=>e.code===code);checks++;};
const assign=(mode='tier_2',version=0,request=id(30),target=client)=>value('select public.set_client_selling_price($1,$2,$3,$4,$5) value',[provider,target,mode,version,request]);
try{
 await db.exec(readFileSync(new URL('./auth-shim.sql',import.meta.url),'utf8'));
 for(const file of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())await db.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 await db.exec(readFileSync(new URL('../proposed-pricing-worksheet.sql',import.meta.url),'utf8'));
 await db.exec(readFileSync(new URL('../proposed-approved-selling-prices.sql',import.meta.url),'utf8'));
 await db.exec("alter table app_private.fulfillment_selling_price_variants add column offer_kind text not null default 'standard'");
 await db.exec(readFileSync(new URL('../proposed-supplier-cost-privacy.sql',import.meta.url),'utf8'));
 await db.exec(readFileSync(new URL('../proposed-client-onboarding.sql',import.meta.url),'utf8'));
 await db.exec(readFileSync(new URL('../proposed-client-onboarding-prices.sql',import.meta.url),'utf8'));
 for(const user of [manager,sales,other,buyer])await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[user,user+'@example.test']);
 for(const [tenant,slug] of [[owner,'fictional-supplier'],[seller,'fictional-seller'],[client,'fictional-client']])
  await db.query('insert into public.tenants(id,name,slug,support_email) values($1,$2,$2,$3)',[tenant,slug,'desk@example.test']);
 await db.query("insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status) values($1,$2,'external','active')",[provider,owner]);
 await db.query("insert into public.fulfillment_provider_services(provider_id,service_key,status) values($1,'fulfillment','enabled')",[provider]);
 await db.query("insert into public.fulfillment_provider_members(provider_id,user_id,role,created_by) values($1,$2,'provider_manager',$2)",[provider,manager]);
 for(const tenant of [seller,client])await db.query('insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by) values($1,$2)',[tenant,manager]);
 await db.query("insert into public.fulfillment_client_members(client_tenant_id,user_id,role,created_by) values($1,$2,'salesperson',$3),($4,$5,'client_owner',$3)",[seller,sales,manager,client,buyer]);
 await db.query('insert into public.fulfillment_client_relationships(provider_id,client_tenant_id,requested_by) values($1,$2,$3)',[provider,client,manager]);
 const low={single:900,six:5000,ten:8000,twelve:9000},high={single:1100,six:6000,ten:10000,twelve:11000};
 const retail=[{source_code:'FIC',name:'Fictional supply',specification:'Fictional ten units',prices:high}];
 const wholesale=[{source_code:'FIC',name:'Fictional supply',specification:'Fictional ten units',tier_2:low,tier_3:high}];
 await db.query('insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by) values($1,$2,1,$3,$4,$5,$6,$7,$8)',
  [book,owner,JSON.stringify(retail),JSON.stringify(wholesale),JSON.stringify([{actual_cost_ten_cents:1000}]),'a'.repeat(64),'Fictional price approval',manager]);
 for(const tenant of [owner,seller])await db.query("insert into app_private.fulfillment_selling_price_sellers(seller_tenant_id,owner_tenant_id,book_id,status,approval_reference) values($1,$2,$3,'active','Fictional share')",[tenant,owner,book]);
 for(const table of ['fulfillment_selling_price_books','fulfillment_selling_price_sellers','fulfillment_selling_price_variants','fulfillment_client_selling_prices','fulfillment_selling_price_events'])
  check(!await value("select has_table_privilege('authenticated',$1,'SELECT,INSERT,UPDATE,DELETE') value",['app_private.'+table]),'private table '+table);
 await db.query("insert into public.fulfillment_client_members(client_tenant_id,user_id,role,created_by) values($1,$2,'client_owner',$2)",[seller,manager]);
 for(const [tenant,product,variant]of [[owner,id(70),id(71)],[seller,id(72),id(73)]]){
  await db.query("insert into public.products(id,tenant_id,name,slug,classification,status)values($1,$2,'Fictional supply','fictional-supply','supplement','active')",[product,tenant]);
  await db.query("insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents,status)values($1,$2,$3,'FIC-10','Kit of 10',10000,'active')",[variant,tenant,product]);
  await db.query("insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by)values($1,$2,'FIC',$3)",[product,tenant,manager]);
  await db.query("insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by)values($1,$2,10,'FIC-10',$3)",[variant,product,manager]);
  await db.query("insert into app_private.fulfillment_selling_price_variants(variant_id,seller_tenant_id,book_id,retail_index,wholesale_index,pack_count,approval_reference)values($1,$2,$3,0,0,10,'Fictional mapping')",[variant,tenant,book]);
 }
 await actor(manager);let supplierPrices=await value('select public.read_approved_pos_prices($1) value',[owner]);
 check(supplierPrices.can_view_costs===true&&supplierPrices.cost_references[0].actual_cost_ten_cents===1000,'supplier manager retains actual costs');
 check(supplierPrices.variants[0].actual_cost_ten_cents===1000,'supplier variant reference stays visible to its manager');
 let otherWorkspace=await value('select public.read_approved_pos_prices($1) value',[seller]);
 check(otherWorkspace.can_view_costs===false&&otherWorkspace.cost_references.length===0&&otherWorkspace.variants[0].actual_cost_ten_cents===null,'same manager gets no supplier costs in a client workspace');
 await actor(sales);let response=await value('select public.read_approved_pos_prices($1) value',[seller]);
 check(response.can_view_costs===false&&response.cost_references.length===0&&response.variants[0].actual_cost_ten_cents===null,'client sales response contains no actual cost values');
 assert.deepEqual(response.retail_rows,retail);assert.deepEqual(response.wholesale_rows,wholesale);check(true,'all approved selling prices are unchanged');
 await denied(()=>value('select public.read_fulfillment_pricing_cost_receipt($1,$2) value',[owner,id(90)]),'42501');
 check(!await value("select has_function_privilege('anon','public.read_approved_pos_prices(uuid)','EXECUTE') value"),'anonymous pricing read remains denied');
 check(response.book_id===book&&response.reference_cost_is_sellable===false,'authorized seller reads only own price scope');
 await denied(()=>value('select public.read_approved_pos_prices($1) value',[owner]),'42501');
 await denied(()=>assign(),'42501');
 await actor(other);await denied(()=>value('select public.read_approved_pos_prices($1) value',[seller]),'42501');
 await actor(manager);
 for(const mode of ['actual_cost','cost','wholesale','',null])await denied(()=>assign(mode),'22023');
 await denied(()=>assign('tier_2',0,id(31),seller),'42501');
 const saved=await assign();check(saved.price_mode==='tier_2'&&saved.version===1&&!saved.access_granted,'assignment grants no access');
 const replay=await assign();check(replay.version===1,'duplicate saves return original assignment');
 await denied(()=>assign('tier_3',0,id(30)),'23505');
 await denied(()=>assign('tier_3',0,id(32)),'40001');
 await actor(buyer);await denied(()=>value('select public.read_my_supplier_price_sheet($1,$2) value',[provider,client]),'42501');
 await root();await db.query("update public.fulfillment_client_relationships set status='active' where provider_id=$1 and client_tenant_id=$2",[provider,client]);
 await actor(buyer);response=await value('select public.read_my_supplier_price_sheet($1,$2) value',[provider,client]);
 check(response.price_mode==='tier_2'&&Object.entries(low).every(([key,value])=>response.rows[0].prices[key]===value),'client receives assigned price only');
 check(!JSON.stringify(response).includes('actual_cost')&&!JSON.stringify(response).includes('tier_3'),'other prices and costs absent from client response');
 await denied(()=>value('select public.read_approved_pos_prices($1) value',[seller]),'42501');
 await actor(manager);const changed=await assign('retail',1,id(33));check(changed.version===2&&changed.price_mode==='retail','manager changes client price mode explicitly');
 response=await value('select public.read_client_selling_price_assignments($1) value',[provider]);check(response[0].price_mode==='retail','administration reads saved selection');
 const details={company_name:'Fictional new customer',slug:'fictional-new-customer',owner_email:'new@example.test',contact_email:'desk@example.test',timezone:'America/New_York',parent_company:'',phone:'',address:{country:'US'}};
 const create=(mode='tier_3',request=id(40),d=details)=>value('select public.create_fulfillment_client_with_prices($1,$2,$3,$4) value',[provider,JSON.stringify(d),mode,request]);
 const newClient=await create();check(newClient.supplier_pricing.price_mode==='tier_3'&&newClient.workspace.client_tenant_id===newClient.supplier_pricing.client_tenant_id,'company and supplier pricing prepared together');
 check((await create()).workspace.client_tenant_id===newClient.workspace.client_tenant_id,'original workspace recovered once');
 await denied(()=>create('retail'),'23505');
 await root();check(Number(await value('select count(*) value from public.fulfillment_client_members where client_tenant_id=$1',[newClient.workspace.client_tenant_id]))===0,'pricing never grants owner access');
 check(Number(await value('select count(*) value from public.fulfillment_client_entitlements where client_tenant_id=$1',[newClient.workspace.client_tenant_id]))===0,'preparation never activates a client entitlement');
 await db.query("update app_private.fulfillment_selling_price_sellers set status='disabled' where seller_tenant_id=$1",[owner]);await actor(manager);
 await denied(()=>create('tier_2',id(41),{...details,slug:'fictional-rollback'}),'23514');await root();
 check(Number(await value("select count(*) value from public.tenants where slug='fictional-rollback'"))===0,'failed pricing rolls back company and invitation');
 await db.query("update app_private.fulfillment_selling_price_sellers set status='active' where seller_tenant_id=$1",[owner]);
 await root();
 check(Number(await value('select count(*) value from app_private.fulfillment_selling_price_events'))===3,'one immutable event per actual edit');
 await denied(()=>db.exec("update app_private.fulfillment_selling_price_books set approval_reference='replace'"),'42501');
 await denied(()=>db.exec('delete from app_private.fulfillment_selling_price_events'),'42501');
 for(const table of ['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number(await value('select count(*) value from public.'+table))===0,'no stock/payment changes');
 await db.query("update public.fulfillment_provider_accounts set status='suspended' where id=$1",[provider]);
 await actor(sales);await denied(()=>value('select public.read_approved_pos_prices($1) value',[seller]),'42501');
 await actor(manager);await denied(()=>assign('tier_3',2,id(34)),'42501');
 console.log(JSON.stringify({status:'passed',checks,hosted:false}));
}catch(error){console.error(JSON.stringify({status:'failed',checks,code:error.code,message:error.message,where:error.where}));process.exitCode=1;}
finally{await db.close();}
