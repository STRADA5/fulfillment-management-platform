// Fresh loopback PostgreSQL only. No supplied targets or credentials are accepted.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {randomBytes} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,dirname,resolve,basename} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
assert.equal(process.argv.length,2,'No hosted targets or arguments are accepted.');
const root=await mkdtemp(join(tmpdir(),'solseal-onboarding-test-'));
assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-onboarding-test-'));
const port=await new Promise((done,reject)=>{const server=createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const p=server.address().port;server.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'pgdata'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const query=async(sql,params=[])=>{const c=cluster.getPgClient('postgres','127.0.0.1');try{await c.connect();return await c.query(sql,params);}finally{await c.end();}};
const id=n=>`fac30000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const manager=id(1),owner=id(2),provider=id(3),operator=id(4);
const info=slug=>({company_name:'Fictional concurrent client',slug,owner_email:'owner@example.test',contact_email:'desk@example.test',timezone:'America/Chicago',parent_company:'',phone:'',address:{country:'US'}});
const actorQuery=async(user,sql,params=[],name='onboarding-race')=>{const c=cluster.getPgClient('postgres','127.0.0.1');try{await c.connect();await c.query("select set_config('application_name',$1,false)",[name]);await c.query('set role authenticated');await c.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:'authenticated'})]);return await c.query(sql,params);}finally{await c.end();}};
const create=(slug,key)=>actorQuery(manager,'select public.create_fulfillment_client_workspace($1,$2,$3) value',[provider,info(slug),id(key)]);
const accept=(invitation,key,name)=>actorQuery(owner,'select public.accept_client_workspace_invitation($1,1,$2) value',[invitation,id(key)],name);
async function waitLocks(names){for(let i=0;i<200;i++){const r=await query("select count(*) from pg_stat_activity where application_name=any($1) and wait_event_type='Lock'",[names]);if(Number(r.rows[0].count)===names.length)return;await delay(25);}throw Error('Concurrent sessions did not reach their checked lock barrier.');}
let checks=0;
try{
 await cluster.initialise();await cluster.start();
 await query(readFileSync(new URL('./auth-shim.sql',import.meta.url),'utf8'));await query('create extension pgcrypto');
 await query(readFileSync(new URL('../migrations/20261015002504_standalone_fulfillment_extraction.sql',import.meta.url),'utf8'));
 await query(readFileSync(new URL('../proposed-client-onboarding.sql',import.meta.url),'utf8'));
 await query('insert into auth.users(id,email,email_confirmed_at) values($1,$3,now()),($2,$4,now())',[manager,owner,'manager@example.test','owner@example.test']);
 await query("insert into public.tenants(id,name,slug,support_email) values($1,'Fictional provider','fictional-provider','desk@example.test')",[operator]);
 await query("insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status) values($1,$2,'external','active')",[provider,operator]);
 await query("insert into public.fulfillment_provider_services(provider_id,service_key,status) values($1,'fulfillment','enabled')",[provider]);
 await query("insert into public.fulfillment_provider_members(provider_id,user_id,role,created_by) values($1,$2,'provider_manager',$2)",[provider,manager]);
 const repeat=await Promise.all([create('same-request',10),create('same-request',10)]);assert.equal(repeat[0].rows[0].value.invitation_id,repeat[1].rows[0].value.invitation_id);checks++;
 const duplicates=await Promise.allSettled([create('same-code',11),create('same-code',12)]);assert.equal(duplicates.filter(x=>x.status==='fulfilled').length,1);assert.equal(duplicates.find(x=>x.status==='rejected').reason.code,'23505');checks+=2;
 const saved=(await create('accept-or-cancel',13)).rows[0].value;
 const holder=cluster.getPgClient('postgres','127.0.0.1');await holder.connect();
 try{
  await holder.query('begin');await holder.query('select 1 from app_private.fulfillment_client_onboardings where id=$1 for update',[saved.invitation_id]);
  // Capture both settlements immediately so a contender rejection cannot go unhandled.
  const a=accept(saved.invitation_id,14,'onboarding-accept-race');
  const b=actorQuery(manager,'select public.cancel_client_workspace_invitation($1,1,$2) value',[saved.invitation_id,id(15)],'onboarding-cancel-race');
  const pair=Promise.allSettled([a,b]);await waitLocks(['onboarding-accept-race','onboarding-cancel-race']);await holder.query('commit');
  const results=await pair;assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.find(x=>x.status==='rejected').reason.code,'40001');checks+=2;
  const state=(await query('select status from app_private.fulfillment_client_onboardings where id=$1',[saved.invitation_id])).rows[0].status;
  const membership=Number((await query('select count(*) from public.fulfillment_client_members where client_tenant_id=$1',[saved.client_tenant_id])).rows[0].count);
  assert.equal(membership,state==='active'?1:0);checks++;
 }finally{await holder.end();}
 const own=(await actorQuery(manager,'select public.create_fulfillment_client_workspace($1,$2,$3) value',[provider,{...info('same-actor-conflict'),owner_email:'manager@example.test'},id(18)])).rows[0].value;
 const requestLock=cluster.getPgClient('postgres','127.0.0.1');await requestLock.connect();
 try{
  await requestLock.query('begin');await requestLock.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[`${manager}:${id(19)}`]);
  const completion=Promise.allSettled([
   actorQuery(manager,'select public.accept_client_workspace_invitation($1,1,$2) value',[own.invitation_id,id(19)],'onboarding-request-accept'),
   actorQuery(manager,'select public.cancel_client_workspace_invitation($1,1,$2) value',[own.invitation_id,id(19)],'onboarding-request-cancel'),
  ]);
  await waitLocks(['onboarding-request-accept','onboarding-request-cancel']);await requestLock.query('commit');
  const results=await completion;assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.find(x=>x.status==='rejected').reason.code,'23505');checks+=2;
 }finally{await requestLock.end();}
 const revoked=(await create('provider-revoked-before-accept',16)).rows[0].value;
 const providerLock=cluster.getPgClient('postgres','127.0.0.1');await providerLock.connect();
 try{
  await providerLock.query('begin');await providerLock.query("update public.fulfillment_provider_accounts set status='suspended' where id=$1",[provider]);
  const completion=Promise.allSettled([accept(revoked.invitation_id,17,'onboarding-provider-race')]);await waitLocks(['onboarding-provider-race']);await providerLock.query('commit');
  const [result]=await completion;assert.equal(result.status,'rejected');assert.equal(result.reason.code,'42501');checks+=2;
  assert.equal(Number((await query('select count(*) from public.fulfillment_client_members where client_tenant_id=$1',[revoked.client_tenant_id])).rows[0].count),0);checks++;
 }finally{await providerLock.end();}
 assert.equal(Number((await query('select count(*) from public.tenant_members')).rows[0].count),0);checks++;
 // Branding races use fictional Storage metadata; no external object service is contacted.
 await query("update public.fulfillment_provider_accounts set status='active' where id=$1",[provider]);
 await query("create schema storage;create table storage.buckets(id text primary key,public boolean not null);create table storage.objects(bucket_id text,name text,metadata jsonb);alter table storage.objects enable row level security;");
 await query(readFileSync(new URL('../proposed-client-branding.sql',import.meta.url),'utf8'));
 await query("insert into storage.buckets values('solseal-client-logos',false)");
 const branded=(await create('branding-race-client',30)).rows[0].value;
 const reserve=(key,version)=>actorQuery(manager,'select public.prepare_client_logo($1,$2,$3,16,true,$4) value',[branded.client_tenant_id,version,'a'.repeat(64),id(key)]);
 const reserves=await Promise.all([reserve(31,0),reserve(31,0)]);assert.deepEqual(reserves[0].rows[0].value,reserves[1].rows[0].value);checks++;
 await query("insert into storage.objects values('solseal-client-logos',$1,'{\"size\":16,\"mimetype\":\"image/png\"}')",[reserves[0].rows[0].value.object_path]);
 const commitLogo=(key,name)=>actorQuery(manager,'select public.commit_client_logo($1,$2) value',[branded.client_tenant_id,id(key)],name);
 const commits=await Promise.all([commitLogo(31),commitLogo(31)]);assert.deepEqual(commits[0].rows[0].value,commits[1].rows[0].value);assert.equal(commits[0].rows[0].value.version,1);checks+=2;
 const next=(await reserve(32,1)).rows[0].value;
 await query("insert into storage.objects values('solseal-client-logos',$1,'{\"size\":16,\"mimetype\":\"image/png\"}')",[next.object_path]);
 const brandLock=cluster.getPgClient('postgres','127.0.0.1');await brandLock.connect();
 try{
  await brandLock.query('begin');await brandLock.query('select 1 from app_private.client_brand_profiles where tenant_id=$1 for update',[branded.client_tenant_id]);
  const changes=Promise.allSettled([
   commitLogo(32,'branding-commit-race'),
   actorQuery(manager,'select public.save_client_branding($1,1,$2,$3) value',[branded.client_tenant_id,{company_name:'Fictional brand update',contact_email:'brand@example.test',phone:'',address:{country:'US'},accent_color:'#123456'},id(33)],'branding-save-race'),
  ]);
  await waitLocks(['branding-commit-race','branding-save-race']);await brandLock.query('commit');
  const results=await changes;assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.find(x=>x.status==='rejected').reason.code,'40001');checks+=2;
  const current=(await actorQuery(manager,'select public.read_client_branding($1) value',[branded.client_tenant_id])).rows[0].value;
  assert.equal(current.version,2);assert.equal(current.logo_id,results[0].status==='fulfilled'?id(32):id(31));checks+=2;
 }finally{await brandLock.end();}
 assert.equal(Number((await query("select count(*) from public.fulfillment_access_audit where action='client_logo_published' and subject_id=$1",[id(31)])).rows[0].count),1);checks++;
 console.log(`Client onboarding: ${checks} native concurrency assertions passed on disposable loopback PostgreSQL.`);
}finally{
 await cluster.stop();
 // Remove only this mkdtemp-created, resolved and checked temporary cluster directory.
 assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-onboarding-test-'));
 await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:300});
}
