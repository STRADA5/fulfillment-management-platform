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
const root=await mkdtemp(join(tmpdir(),'solseal-client-pause-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-client-pause-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0,succeeded=false;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 await cluster.initialise();await cluster.start();const seed=await connect();await seed.query('create extension pgcrypto');
 const f=await seedCompanyPriceEditor({exec:s=>seed.query(s),query:(...args)=>seed.query(...args)});
 for(const r of JSON.parse(readFileSync('tmp/client-pause-owner-callers.json','utf8')).filter(r=>r.schema==='app_private'&&r.name.startsWith('require_')))await seed.query(r.definition);
 for(const path of ['supabase/proposed-staff-invitation-registration.sql','supabase/proposed-client-onboarding.sql','supabase/proposed-staff-mail-delivery.sql','supabase/proposed-strada-relationship-control.sql','supabase/proposed-client-pause-controls.sql','supabase/proposed-client-pause-workspace-views.sql','supabase/proposed-client-pause-invitation-gates.sql','supabase/proposed-client-pause-history.sql','supabase/proposed-client-pause-read-only-gate.sql'])await seed.query(readFileSync(path,'utf8'));
 const sf='8174278e-afa5-46e7-b57a-01a1c618a182';
 await seed.query("insert into public.tenants(id,name,slug,support_email)values($1,'Fictional Strada','fictional-native-pause','desk@example.test')",[sf]);await seed.query("update public.fulfillment_provider_accounts set operator_tenant_id=$1,account_kind='internal' where id=$2",[sf,f.provider]);
 const relation=(await seed.query('select id from public.fulfillment_client_relationships where provider_id=$1',[f.provider])).rows[0].id;
 await seed.query("insert into public.fulfillment_client_services(relationship_id,service_key,status)values($1,'fulfillment','enabled')",[relation]);
 const a=await connect(),b=await connect(),holder=await connect(),sales=await connect();
 const actor=async(c,user=f.manager)=>{await c.query('reset role;set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:'authenticated'})]);};await Promise.all([actor(a),actor(b),actor(sales,f.sales)]);
 // Reach the private guards as an RPC would internally; never grant schema access to a browser role.
 await sales.query('reset role');
 const state=async c=>(await c.query('select public.read_strada_client_control($1) value',[relation])).rows[0].value;
 const verified={source:'manual_membership_payment_verification',confirmed:true,reference:'FICTIONAL-NATIVE-RECEIPT',amount_cents:10000,currency:'USD',paid_at:new Date().toISOString(),period_end:new Date(Date.now()+31*86400000).toISOString().slice(0,10)};
 const change=(c,s,operation,request,verification=null)=>c.query('select public.change_strada_client_control($1,$2,$3,$4,$5,$6) value',[relation,JSON.stringify(s.versions),operation,'Fictional overdue membership',verification?JSON.stringify(verification):null,request]);
 const first=await state(a),competing=await Promise.allSettled([change(a,first,'pause_workspace',id(981)),change(b,first,'pause_workspace',id(982))]);
 check(competing.filter(r=>r.status==='fulfilled').length===1,'only one of two competing workspace pauses succeeds');for(const r of competing.filter(r=>r.status==='rejected'))check(r.reason.code==='40001','stale or busy pause fails explicitly');
 const paused=await state(a);check(paused.workspace_paused&&paused.versions.workspace===1&&!paused.fulfillment_paused,'one workspace pause preserves the independent fulfillment service');
 const winner=competing[0].status==='fulfilled'?id(981):id(982),replay=(await change(a,first,'pause_workspace',winner)).rows[0].value;check(replay.versions.workspace===1,'original pause replay returns one immutable result');
 check((await sales.query("select app_private.has_fulfillment_client_capability($1,$2,'client.sales.create') value",[f.sales,f.client])).rows[0].value===false,'a paused salesperson loses live authorization');
 await change(a,paused,'restore_workspace',id(983),verified);const restored=await state(a);
 await sales.query('begin');await sales.query("select app_private.has_fulfillment_client_capability($1,$2,'client.sales.create')",[f.sales,f.client]);
 await assert.rejects(()=>change(a,restored,'pause_workspace',id(984)),e=>e.code==='40001');checks++;await sales.query('commit');
 check(!(await state(a)).workspace_paused,'an in-flight authorized client transaction prevents a partial workspace pause');
 await sales.query('begin');await sales.query("select app_private.require_active_fulfillment_relationship($1,$2,$3,'fulfillment')",[relation,f.provider,f.client]);
 await assert.rejects(()=>change(a,restored,'pause_fulfillment',id(985)),e=>e.code==='40001');checks++;await sales.query('commit');
 const service=(await change(a,restored,'pause_fulfillment',id(985))).rows[0].value;check(service.fulfillment_paused&&!service.workspace_paused,'service pause applies after the in-flight operation completes');
 check((await sales.query("select app_private.has_fulfillment_client_capability($1,$2,'client.sales.create') value",[f.sales,f.client])).rows[0].value===true,'a service pause preserves the company own selling workspace');
 const fenced=(await a.query('select public.check_strada_client_control_request($1,$2) value',[relation,id(986)])).rows[0].value;check(fenced.state==='not_applied','recovery permanently fences a proven missing request');
 await assert.rejects(()=>change(a,service,'pause_workspace',id(986)),e=>e.code==='23505');checks++;
 await holder.query('begin');await holder.query("update public.fulfillment_provider_members set status='disabled' where provider_id=$1 and user_id=$2",[f.provider,f.manager]);
 await assert.rejects(()=>change(a,service,'pause_workspace',id(987)),e=>e.code==='40001');checks++;await holder.query('commit');await assert.rejects(()=>change(a,service,'pause_workspace',id(987)),e=>e.code==='42501');checks++;
 const raw=(await seed.query('select workspace_paused from app_private.client_workspace_controls where client_tenant_id=$1',[f.client])).rows[0];check(raw.workspace_paused===false,'revoked manager cannot pause the company through an old session');
 check(Number((await seed.query('select count(*) n from public.payment_transactions')).rows[0].n)===0,'no processor payment is invented');check(Number((await seed.query('select count(*) n from public.fulfillment_client_members')).rows[0].n)===2,'ownership and company membership remain intact');
 check(Number((await seed.query('select count(*) n from app_private.strada_client_control_events')).rows[0].n)===3,'exactly the three deliberate changes have immutable audit events');
 succeeded=true;console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false,real_companies_paused:0}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});if(!succeeded)process.exitCode=1;}
