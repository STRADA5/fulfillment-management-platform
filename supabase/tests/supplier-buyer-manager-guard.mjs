// Real authorization functions in disposable offline PostgreSQL only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {seedCompanyPriceEditor} from './helpers/company-price-editor-fixture.mjs';
import {buildSupplierBuyerManagerGuard} from '../../scripts/build-supplier-buyer-manager-guard.mjs';
assert.equal(process.argv.length,2);
const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const check=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 const f=await seedCompanyPriceEditor(db),root=()=>db.exec('reset role');
 for(const row of JSON.parse(readFileSync('tmp/client-pause-owner-callers.json','utf8')).filter(r=>r.schema==='app_private'&&r.name==='require_bulk_seller'))await db.exec(row.definition);
 for(const file of['proposed-client-onboarding.sql','proposed-staff-mail-delivery.sql','proposed-strada-relationship-control.sql','proposed-client-pause-controls.sql'])await db.exec(readFileSync('supabase/'+file,'utf8'));
 const value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value;
 await db.query('insert into public.profiles(id,email)values($1,$2)',[f.clientOwner,'fictional-owner@example.test']);
 await db.query("insert into public.tenant_members(tenant_id,user_id,role,status,access_origin)values($1,$2,'owner','active','tenant')",[f.client,f.clientOwner]);
 const hash=await value("select md5(pg_get_functiondef('app_private.require_bulk_seller(uuid)'::regprocedure))value");
 const counts=await value("select jsonb_build_array((select count(*) from public.tenant_members),(select count(*) from public.fulfillment_provider_members),(select count(*) from public.bulk_buyer_accounts),(select count(*) from public.bulk_buyer_members))value");
 await f.actor(f.manager);await assert.rejects(()=>value('select public.read_fulfillment_buyer_portal_settings_context($1)value',[f.supplier]),e=>e.code==='42501');checks++;await root();
 await db.exec(buildSupplierBuyerManagerGuard(hash));
 const allowed=async(user,tenant)=>{await f.actor(user);await value('select public.read_fulfillment_buyer_portal_settings_context($1)value',[tenant]);checks++;};
 const denied=async(user,tenant)=>{await f.actor(user);await assert.rejects(()=>value('select public.read_fulfillment_buyer_portal_settings_context($1)value',[tenant]),e=>e.code==='42501');checks++;};
 await allowed(f.manager,f.supplier);await allowed(f.clientOwner,f.client);await denied(f.manager,f.client);await denied(f.sales,f.supplier);await denied(f.outsider,f.supplier);
 await root();await db.query("update public.fulfillment_provider_members set role='warehouse_staff' where provider_id=$1 and user_id=$2",[f.provider,f.manager]);await denied(f.manager,f.supplier);
 await root();await db.query("update public.fulfillment_provider_members set role='provider_manager',status='disabled' where provider_id=$1 and user_id=$2",[f.provider,f.manager]);await denied(f.manager,f.supplier);
 await root();await db.query("update public.fulfillment_provider_members set status='active' where provider_id=$1 and user_id=$2",[f.provider,f.manager]);await db.query("update public.fulfillment_provider_services set status='disabled' where provider_id=$1 and service_key='fulfillment'",[f.provider]);await denied(f.manager,f.supplier);
 await root();await db.query("update public.fulfillment_provider_services set status='enabled' where provider_id=$1 and service_key='fulfillment'",[f.provider]);await db.query("update public.fulfillment_provider_accounts set status='suspended' where id=$1",[f.provider]);await denied(f.manager,f.supplier);
 await root();await db.query("update public.fulfillment_provider_accounts set status='active' where id=$1",[f.provider]);
 await db.query("insert into app_private.client_workspace_controls(client_tenant_id,workspace_paused,version,updated_by) values($1,true,1,$2)",[f.supplier,f.manager]);await denied(f.manager,f.supplier);
 await root();await db.query('delete from app_private.client_workspace_controls where client_tenant_id=$1',[f.supplier]);
 check(await value("select jsonb_build_array((select count(*) from public.tenant_members),(select count(*) from public.fulfillment_provider_members),(select count(*) from public.bulk_buyer_accounts),(select count(*) from public.bulk_buyer_members))value"),counts);
 await assert.rejects(()=>db.exec(buildSupplierBuyerManagerGuard(hash)),/supplier_buyer_manager_predecessor_changed/);checks++;await db.exec('rollback');
 console.log(JSON.stringify({status:'passed',checks,hosted:false,membership_grants:0,buyer_accounts_created:0}));
}catch(e){console.error(JSON.stringify({status:"failed",checks,code:e.code,message:e.message}));process.exitCode=1;}finally{await db.close();}


