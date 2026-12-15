// Disposable local database only. No hosted authorization or company change.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {seedCompanyPriceEditor,editorId as id} from './helpers/company-price-editor-fixture.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const check=(v,m)=>{assert.ok(v,m);checks++;},deny=async fn=>{await assert.rejects(fn,e=>e.code==='42501');checks++;};
try{
 const f=await seedCompanyPriceEditor(db);await db.exec(readFileSync('supabase/proposed-strada-relationship-control.sql','utf8'));
 const relation=await f.value('select id value from public.fulfillment_client_relationships where provider_id=$1',[f.provider]);
 const revoke=(request=id(800))=>f.value('select public.revoke_fulfillment_client_relationship($1,1,$2) value',[relation,request]);
 const snapshot=await f.value("select md5(string_agg(to_jsonb(b)::text,'' order by id)) value from app_private.fulfillment_selling_price_books b");
 await f.actor(f.clientOwner);await deny(()=>revoke());await f.actor(f.manager);await deny(()=>revoke());
 await db.exec('reset role');const sf='8174278e-afa5-46e7-b57a-01a1c618a182';
 await db.query("insert into public.tenants(id,name,slug,support_email)values($1,'Fictional Strada','fictional-strada','synthetic@example.test')",[sf]);
 await db.query("update public.fulfillment_provider_accounts set operator_tenant_id=$1,account_kind='internal' where id=$2",[sf,f.provider]);
 await f.actor(f.sales);await deny(()=>revoke());
 await db.exec('reset role');await db.query("update public.fulfillment_provider_services set status='disabled' where provider_id=$1",[f.provider]);await f.actor(f.manager);await deny(()=>revoke());
 await db.exec('reset role');await db.query("update public.fulfillment_provider_services set status='enabled' where provider_id=$1",[f.provider]);
 await db.query('update auth.users set email_confirmed_at=null where id=$1',[f.manager]);await f.actor(f.manager);await deny(()=>revoke());
 await db.exec('reset role');await db.query('update auth.users set email_confirmed_at=now() where id=$1',[f.manager]);await f.actor(f.manager);
 const saved=await revoke();check(saved.status==='revoked'&&saved.version===2,'only the exact supplier manager can end its relationship');
 assert.deepEqual(await revoke(),saved);checks++;
 await db.exec('reset role');await db.query("update public.fulfillment_provider_members set status='disabled' where provider_id=$1 and user_id=$2",[f.provider,f.manager]);await f.actor(f.manager);await deny(()=>revoke());
 await db.exec('reset role');check(await f.value('select status value from public.fulfillment_client_entitlements where client_tenant_id=$1',[f.client])==='disabled','existing entitlement shutdown is preserved');
 check(await f.value("select md5(string_agg(to_jsonb(b)::text,'' order by id)) value from app_private.fulfillment_selling_price_books b")===snapshot,'historical price books remain intact');
 check(Number(await f.value("select count(*) value from public.fulfillment_access_audit where action='client_relationship_revoked'"))===1,'one immutable audit entry survives replay');
 check(Number(await f.value('select count(*) value from public.fulfillment_client_members'))===2,'ending a relationship does not delete client membership history');
 check(Number(await f.value('select count(*) value from public.payment_transactions'))===0,'access controls do not invent payment evidence');
 console.log(JSON.stringify({status:'passed',checks,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
