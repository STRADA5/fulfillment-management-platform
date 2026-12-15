// Disposable real-schema PostgreSQL only; accepts no hosted URL or credentials.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {seedCompanyPriceEditor,editorId as id} from './helpers/company-price-editor-fixture.mjs';
assert.equal(process.argv.length,2);
const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const check=(a,b)=>{assert.deepEqual(a,b);checks++;};
const read=p=>readFileSync('supabase/'+p,'utf8');
try{
 const f=await seedCompanyPriceEditor(db);
 await db.exec(read('proposed-client-purchasing.sql'));
 await db.exec(read('proposed-client-pause-controls.sql'));
 await db.exec(read('proposed-client-pause-read-only-gate.sql'));
 const predecessor=JSON.parse(readFileSync('tmp/supplier-dashboard-predecessor.json','utf8')).definition;
 await db.exec(predecessor);
 const stable=()=>f.value("select jsonb_build_object('members',(select jsonb_agg(to_jsonb(x) order by id)from public.fulfillment_client_members x),'provider_members',(select jsonb_agg(to_jsonb(x)order by id)from public.fulfillment_provider_members x),'stock',(select count(*)from public.fulfillment_stock_balances),'orders',(select count(*)from public.orders),'payments',(select count(*)from public.payment_transactions))value");
 const before=await stable();
 await f.actor(f.manager);
 await assert.rejects(()=>f.value('select public.read_client_supplier_setup($1)value',[f.supplier]),e=>e.code==='42501');checks++;
 await db.exec('reset role');
 const migration=read('proposed-supplier-dashboard-association.sql');await db.exec(migration);check(await stable(),before);
 await f.actor(f.manager);check((await f.value('select public.read_client_supplier_setup($1)value',[f.supplier])).accounts,[]);
 await assert.rejects(()=>f.value('select public.read_client_supplier_setup($1)value',[f.client]),e=>e.code==='42501');checks++;
 await f.actor(f.outsider);await assert.rejects(()=>f.value('select public.read_client_supplier_setup($1)value',[f.supplier]),e=>e.code==='42501');checks++;
 await db.exec('reset role');
 for(const [table,change,restore]of[
  ['fulfillment_provider_members',"status='disabled'","status='active'"],
  ['fulfillment_provider_members',"role='warehouse_staff'","role='provider_manager'"],
  ['fulfillment_provider_services',"status='disabled'","status='enabled'"],
  ['fulfillment_provider_accounts',"status='suspended'","status='active'"],
 ]){
  await db.exec(`update public.${table} set ${change}`);await f.actor(f.manager);
  await assert.rejects(()=>f.value('select public.read_client_supplier_setup($1)value',[f.supplier]),e=>e.code==='42501');checks++;
  await db.exec('reset role');await db.exec(`update public.${table} set ${restore}`);
 }
 await db.query('insert into app_private.client_workspace_controls(client_tenant_id,workspace_paused,updated_by)values($1,true,$2)',[f.supplier,f.manager]);
 await f.actor(f.manager);await assert.rejects(()=>f.value('select public.read_client_supplier_setup($1)value',[f.supplier]),e=>e.code==='42501');checks++;
 await db.exec('reset role');await db.query('update app_private.client_workspace_controls set workspace_paused=false where client_tenant_id=$1',[f.supplier]);
 await db.query("insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled)values($1,'fictional-supplier','Fictional supplier',true)",[f.supplier]);
 await db.query("insert into public.customers(id,tenant_id,email)values($1,$2,$3)",[id(101),f.supplier,f.clientOwner+'@example.test']);
 await db.query("insert into public.customer_addresses(id,tenant_id,customer_id,line1,city,region,postal_code)values($1,$2,$3,'1 Fictional Way','Reno','NV','89501')",[id(102),f.supplier,id(101)]);
 await db.query("insert into public.fulfillment_location_addresses(id,name,line1,city,region,postal_code)values($1,'Fictional','1 Fictional Way','Reno','NV','89501')",[id(103)]);
 await db.query("insert into public.fulfillment_locations(id,provider_id,kind,code,name,timezone,address_id,created_by)values($1,$2,'warehouse','SYN','Fictional source','America/Chicago',$3,$4)",[id(104),f.provider,id(103),f.manager]);
 await db.query("insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,fulfillment_location_id,active)values($1,$2,$3,$4,'Fictional client buyer',$5,true)",[id(105),f.supplier,id(101),id(102),id(104)]);
 await f.actor(f.manager);const proposed=await f.value('select public.propose_client_supplier_account($1,$2,$3,$4)value',[f.supplier,'synthetic-client',id(105),id(106)]);check(proposed.status,'pending');
 check(await f.value('select public.propose_client_supplier_account($1,$2,$3,$4)value',[f.supplier,'synthetic-client',id(105),id(106)]),proposed);
 await f.actor(f.clientOwner);await assert.rejects(()=>f.value('select public.accept_client_supplier_account($1,$2,1,$3)value',[f.client,proposed.id,id(107)]),e=>e.code==='42501');checks++;
 await db.exec('reset role');check(Number(await f.value('select count(*)value from public.bulk_buyer_members')),0);
 await db.query('insert into public.bulk_buyer_members(account_id,user_id)values($1,$2)',[id(105),f.clientOwner]);
 await f.actor(f.clientOwner);const accepted=await f.value('select public.accept_client_supplier_account($1,$2,1,$3)value',[f.client,proposed.id,id(107)]);check(accepted.status,'active');
 check(await f.value('select public.accept_client_supplier_account($1,$2,1,$3)value',[f.client,proposed.id,id(107)]),accepted);
 check((await f.value('select public.read_client_purchase_workspace($1)value',[f.client])).suppliers[0].account_id,id(105));
 await db.exec('reset role');check(await stable(),before);
 check(await f.value("select has_function_privilege('authenticated','app_private.require_client_supplier_manager(uuid)','EXECUTE')value"),false);
 console.log(JSON.stringify({status:'passed',checks,hosted:false,stock_writes:0,access_grants:0}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
