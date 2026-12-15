// Disposable PostgreSQL and fictional buyer identities only. No hosted calls.
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {seedCompanyPriceEditor,editorId as id} from './helpers/company-price-editor-fixture.mjs';
import {buildBuyerOwnedSourceGuard} from '../../scripts/build-buyer-owned-source-guard.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const check=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 const f=await seedCompanyPriceEditor(db),value=f.value;
 await db.query("insert into public.fulfillment_location_addresses(id,name,line1,city,region,postal_code)values($1,'Fictional warehouse','1 Example St','Reno','NV','89501')",[id(110)]);
 await db.query("insert into public.fulfillment_locations(id,provider_id,kind,code,name,timezone,address_id,created_by)values($1,$2,'warehouse','EXAMPLE','Fictional source','America/Chicago',$3,$4)",[id(111),f.provider,id(110),f.manager]);
 for(const[owner,n]of[[f.supplier,120],[f.client,130]]){
  await db.query("insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled)values($1,$2,'Fictional portal',true)",[owner,'fictional-'+n]);
  await db.query("insert into public.customers(id,tenant_id,email,first_name)values($1,$2,'buyer@example.test','Fictional buyer')",[id(n),owner]);
  await db.query("insert into public.customer_addresses(id,tenant_id,customer_id,name,line1,city,region,postal_code,country)values($1,$2,$3,'Fictional address','2 Example St','Reno','NV','89501','US')",[id(n+1),owner,id(n)]);
  await db.query("insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,currency,shipping_cents,tax_basis_points,fulfillment_location_id)values($1,$2,$3,$4,'Fictional account',true,'USD',0,0,$5)",[id(n+2),owner,id(n),id(n+1),id(111)]);
  await db.query('insert into public.bulk_buyer_members(account_id,user_id,active)values($1,$2,true)',[id(n+2),f.clientOwner]);
 }
 await db.query("insert into public.fulfillment_client_services(relationship_id,service_key,status)select id,'fulfillment','enabled'from public.fulfillment_client_relationships where provider_id=$1 and client_tenant_id=$2",[f.provider,f.client]);
 const call=async(account,user=f.clientOwner)=>{await f.actor(user);await db.exec('reset role');return value('select app_private.require_buyer_commerce_account((select a from public.bulk_buyer_accounts a where id=$1))value',[account]);};
 await assert.rejects(()=>call(id(122)),e=>e.code==='42501'&&e.message==='fulfillment_relationship_required');checks++;
 const hash=await value("select md5(pg_get_functiondef('app_private.require_buyer_commerce_account(public.bulk_buyer_accounts)'::regprocedure))value");
 await db.exec(buildBuyerOwnedSourceGuard(hash));await call(id(122));checks++;await call(id(132));checks++;
 const deny=async(account,user=f.clientOwner)=>{await assert.rejects(()=>call(account,user),e=>['42501','23514'].includes(e.code));checks++;};
 await deny(id(122),f.outsider);await deny(id(122),f.manager);
 await db.query("update public.fulfillment_provider_accounts set status='suspended'where id=$1",[f.provider]);await deny(id(122));await db.query("update public.fulfillment_provider_accounts set status='active'where id=$1",[f.provider]);
 await db.query("update public.fulfillment_locations set status='held'where id=$1",[id(111)]);await deny(id(122));await db.query("update public.fulfillment_locations set status='active'where id=$1",[id(111)]);
 await db.query("update public.fulfillment_client_relationships set status='revoked'where provider_id=$1 and client_tenant_id=$2",[f.provider,f.client]);await deny(id(132));await call(id(122));checks++;
 await db.query('update public.bulk_buyer_members set active=false where account_id=$1',[id(122)]);await deny(id(122));
 check(Number(await value('select count(*)value from public.fulfillment_client_relationships where provider_id=$1 and client_tenant_id=$2',[f.provider,f.supplier])),0);
 for(const role of['anon','authenticated','service_role'])check(await value("select has_function_privilege($1,'app_private.require_buyer_commerce_account(public.bulk_buyer_accounts)','EXECUTE')value",[role]),false);
 console.log(JSON.stringify({status:'passed',checks,hosted:false,auto_relationships_created:0}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message}));process.exitCode=1;}finally{await db.close();}
