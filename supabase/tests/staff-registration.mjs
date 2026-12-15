import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {seedCompanyPriceEditor,editorId as id} from './helpers/company-price-editor-fixture.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 const f=await seedCompanyPriceEditor(db);await db.exec(readFileSync('supabase/proposed-staff-invitation-registration.sql','utf8'));
 await db.query("insert into public.fulfillment_staff_invitations(id,scope_kind,client_tenant_id,invited_email,role,invited_by,expires_at)values($1,'client',$2,'invited@example.test','client_manager',$3,now()+interval '1 day')",[id(100),f.client,f.manager]);
 await db.exec('set role anon');const eligible=(email='invited@example.test',invitation=id(100))=>f.value('select public.staff_invitation_signup_eligible($1,$2) value',[invitation,email]);
 eq(await eligible(),true);eq(await eligible('INVITED@example.test'),true);eq(await eligible('other@example.test'),false);eq(await eligible('invited@example.test',id(101)),false);eq(await eligible(' invited@example.test'),false);
 await db.exec('reset role');await db.query("update public.fulfillment_staff_invitations set status='revoked' where id=$1",[id(100)]);await db.exec('set role anon');eq(await eligible(),false);
 await db.exec('reset role');await db.query("update public.fulfillment_staff_invitations set status='pending',expires_at=now()-interval '1 minute' where id=$1",[id(100)]);await db.exec('set role anon');eq(await eligible(),false);
 await db.exec('reset role');await db.query("update public.fulfillment_staff_invitations set expires_at=now()+interval '1 day' where id=$1",[id(100)]);await db.query("update public.fulfillment_client_entitlements set status='suspended' where client_tenant_id=$1",[f.client]);await db.exec('set role anon');eq(await eligible(),false);
 await assert.rejects(()=>db.query('select * from public.fulfillment_staff_invitations'),e=>e.code==='42501');checks++;
 await db.exec('reset role');eq(Number(await f.value('select count(*) value from auth.users')),4);eq(Number(await f.value('select count(*) value from public.fulfillment_client_members')),2);console.log(JSON.stringify({status:'passed',checks,hosted:false,users_and_memberships_not_created:true}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message}));process.exitCode=1;}finally{await db.close();}
