// Disposable loopback PostgreSQL, fictional identities, no hosted target accepted.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {randomBytes} from 'node:crypto';
import {mkdtemp,rm,lstat} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,dirname,resolve,basename} from 'node:path';
import {seedCompanyPriceEditor,editorId as id} from './helpers/company-price-editor-fixture.mjs';
assert.equal(process.argv.length,2);
const root=await mkdtemp(join(tmpdir(),'solseal-client-owner-mail-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-client-owner-mail-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0,succeeded=false;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 await cluster.initialise();await cluster.start();const seed=await connect();await seed.query('create extension pgcrypto');


 const f=await seedCompanyPriceEditor({exec:s=>seed.query(s),query:(...args)=>seed.query(...args)});await seed.query(readFileSync('supabase/proposed-staff-mail-delivery.sql','utf8'));await seed.query(readFileSync('supabase/proposed-client-onboarding.sql','utf8'));await seed.query(readFileSync('supabase/proposed-client-setup-lookup.sql','utf8'));await seed.query(readFileSync('supabase/proposed-client-owner-mail.sql','utf8'));
 const sf='8174278e-afa5-46e7-b57a-01a1c618a182';await seed.query("insert into public.tenants(id,name,slug,support_email)values($1,'Fictional Strada','fictional-strada','synthetic@example.test')",[sf]);await seed.query("update public.fulfillment_provider_accounts set operator_tenant_id=$1,account_kind='internal' where id=$2",[sf,f.provider]);
 await seed.query('set role authenticated');await seed.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.manager,role:'authenticated'})]);
 const details={company_name:'Fictional Native Client',slug:'fictional-native-client',owner_email:'owner@example.test',contact_email:'desk@example.test',timezone:'America/Chicago',parent_company:'',phone:'',address:{}};
 const invitation=(await seed.query('select public.create_fulfillment_client_workspace($1,$2,$3) value',[f.provider,JSON.stringify(details),id(900)])).rows[0].value.invitation_id;await seed.query('reset role');
 const a=await connect(),b=await connect(),admin=await connect(),w1=await connect(),w2=await connect(),holder=await connect();
 const actor=async(c,u)=>{await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:u,role:'authenticated'})]);};
 await Promise.all([actor(a,f.manager),actor(b,f.manager),actor(admin,f.manager)]);for(const w of [w1,w2]){await w.query('set role service_role');await w.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");}
 const auth=(await admin.query('select public.begin_staff_mail_connection($1,0,$2) value',['sender@example.test',id(901)])).rows[0].value;
 const credential={version:1,ciphertext:'fictional-only',iv:'fictional-only',tag:'fictional-only'};
 await w1.query('select public.save_staff_mail_connection($1,$2,0,$3)',['sender@example.test',JSON.stringify(credential),auth.authorization_id]);
 const begin=(c,request=id(902),resend=false,ack=false)=>c.query('select public.begin_client_owner_invitation_delivery($1,1,$2,$3,$4) value',[invitation,request,resend,ack]);
 const claims=await Promise.allSettled([begin(a),begin(b)]),good=claims.filter(r=>r.status==='fulfilled');check(good.length>=1,'an original email request can be claimed');for(const r of claims.filter(r=>r.status==='rejected'))check(r.reason.code==='40001','concurrent caller receives an explicit busy response');
 const first=good[0].value.rows[0].value,retry=(await begin(b)).rows[0].value;check(first.attempt_id===retry.attempt_id,'one original request produces one delivery attempt');
 const acquire=w=>w.query('select public.acquire_client_owner_invitation_delivery($1) value',[first.attempt_id]);
 const workers=await Promise.allSettled([acquire(w1),acquire(w2)]);check(workers.filter(r=>r.status==='fulfilled'&&r.value.rows[0].value!==null).length===1,'only one worker gets sender credentials');for(const r of workers.filter(r=>r.status==='rejected'))check(r.reason.code==='55P03'||r.reason.code==='40001','worker contention cannot authorize another send');
 await w1.query('select public.finish_client_owner_invitation_delivery($1,$2,$3)',[first.attempt_id,'sent','<fictional-native-receipt@example.test>']);check((await begin(a)).rows[0].value.state==='sent','a lost finish reply recovers Sent');
 await seed.query("update app_private.fulfillment_client_owner_mail_attempts set finished_at=now()-interval '1 minute' where id=$1",[first.attempt_id]);
 const second=(await begin(a,id(903),true)).rows[0].value;
 await holder.query('begin');await holder.query("update public.fulfillment_provider_members set status='disabled' where provider_id=$1 and user_id=$2",[f.provider,f.manager]);
 const blocked=(await w1.query('select public.acquire_client_owner_invitation_delivery($1) value',[second.attempt_id])).rows[0].value;check(blocked===null,'authority changing during the claim cannot disclose a sender credential');await holder.query('commit');
 await assert.rejects(()=>begin(a,id(904)),e=>e.code==='42501');checks++;
 check((await seed.query('select state from app_private.fulfillment_client_owner_mail_attempts where id=$1',[second.attempt_id])).rows[0].state==='failed','an unsent blocked claim becomes retryable instead of falsely Sent');
 await seed.query("update public.fulfillment_provider_members set status='active' where provider_id=$1 and user_id=$2",[f.provider,f.manager]);
 const authorization=(await admin.query('select public.begin_staff_mail_connection($1,1,$2) value',['sender@example.test',id(905)])).rows[0].value;
 await holder.query('begin');await holder.query("update public.fulfillment_provider_members set status='disabled' where provider_id=$1 and user_id=$2",[f.provider,f.manager]);
 await assert.rejects(()=>w1.query('select public.save_staff_mail_connection($1,$2,1,$3)',['sender@example.test',JSON.stringify(credential),authorization.authorization_id]),e=>e.code==='40001');checks++;await holder.query('commit');
 await assert.rejects(()=>w1.query('select public.save_staff_mail_connection($1,$2,1,$3)',['sender@example.test',JSON.stringify(credential),authorization.authorization_id]),e=>e.code==='42501');checks++;
 check(Number((await seed.query('select version from app_private.fulfillment_staff_mail_connection')).rows[0].version)===1,'revoked sender admin cannot replace the stored connection');
 check(Number((await seed.query('select count(*) n from public.payment_transactions')).rows[0].n)===0,'no payment is fabricated');check((await seed.query('select status from app_private.fulfillment_client_onboardings where id=$1',[invitation])).rows[0].status==='pending','delivery does not accept membership');
 succeeded=true;console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false,real_email_sent:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});if(!succeeded)process.exitCode=1;}
