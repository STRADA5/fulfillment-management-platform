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
const root=await mkdtemp(join(tmpdir(),'solseal-google-mail-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-google-mail-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0,succeeded=false;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 await cluster.initialise();await cluster.start();const seed=await connect();await seed.query('create extension pgcrypto');
 const f=await seedCompanyPriceEditor({exec:s=>seed.query(s),query:(...args)=>seed.query(...args)});
 for(const path of ['supabase/proposed-staff-mail-delivery.sql','supabase/proposed-client-onboarding.sql','supabase/proposed-client-owner-mail.sql','supabase/proposed-google-mail-connection.sql'])await seed.query(readFileSync(path,'utf8'));
 const sf='8174278e-afa5-46e7-b57a-01a1c618a182',callback='https://solsealos.com/api/mail/google/callback',appHash='a'.repeat(64);
 await seed.query("insert into public.tenants(id,name,slug,support_email)values($1,'Fictional Strada','fictional-native-google','sender@example.test')",[sf]);await seed.query("update public.fulfillment_provider_accounts set operator_tenant_id=$1,account_kind='internal' where id=$2",[sf,f.provider]);
 const a=await connect(),b=await connect(),w1=await connect(),w2=await connect(),holder=await connect();
 const actor=async c=>{await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.manager,role:'authenticated'})]);};
 await Promise.all([actor(a),actor(b),actor(holder)]);for(const w of [w1,w2])await w.query('set role service_role');
 const begin=(client,hash,version,request)=>client.query('select public.begin_google_mail_connection($1,$2,$3,$4,$5,$6) value',['sender@example.test',version,hash,appHash,callback,request]);
 const first=(await begin(a,'1'.repeat(64),0,id(970)) ).rows[0].value;
 const claim=c=>c.query('select public.claim_google_mail_connection($1,$2,$3) value',['1'.repeat(64),appHash,callback]);
 const competing=await Promise.allSettled([claim(a),claim(b)]);check(competing.filter(r=>r.status==='fulfilled').length===1,'only one callback can consume the Google flow');for(const r of competing.filter(r=>r.status==='rejected'))check(r.reason.code==='40001','competing callback fails closed');
 const credential={version:2,kind:'google_oauth',subject:'fictional-subject',client_id_sha256:appHash,iv:'A'.repeat(16),tag:'A'.repeat(22),ciphertext:'A'.repeat(32)};
 const save=(client,authorization=first.authorization_id,value=credential)=>client.query('select public.save_google_mail_connection($1,$2) value',[authorization,JSON.stringify(value)]);
 const saves=await Promise.allSettled([save(w1),save(w2)]);check(saves.filter(r=>r.status==='fulfilled').length>=1,'one worker can save Google consent');for(const r of saves.filter(r=>r.status==='rejected'))check(r.reason.code==='40001','save contention is explicit busy');
 check((await save(w1)).rows[0].value.version===1,'lost save response recovers the same configuration version');
 const rotated={...credential,ciphertext:'B'.repeat(32)};
 const rotate=w=>w.query('select public.rotate_google_mail_refresh_token(1,$1,$2) value',[JSON.stringify(credential),JSON.stringify(rotated)]);
 const rotations=await Promise.all([rotate(w1),rotate(w2)]);check(rotations.every(r=>r.rows[0].value.rotated),'concurrent identical token rotations safely recover one result');
 check(Number((await seed.query("select count(*) n from app_private.fulfillment_staff_mail_events where event_kind='sender_google_refresh_rotated'")).rows[0].n)===1,'refresh rotation is audited once');
 const second=(await begin(a,'2'.repeat(64),1,id(971))).rows[0].value;await a.query('select public.claim_google_mail_connection($1,$2,$3)',['2'.repeat(64),appHash,callback]);
 await holder.query('begin');await holder.query('select public.disconnect_staff_mail_connection(1,$1)',[id(972)]);
 const pid=Number((await w1.query('select pg_backend_pid() pid')).rows[0].pid),pending=save(w1,second.authorization_id,{...credential,ciphertext:'C'.repeat(32)}).then(r=>({ok:true,r}),error=>({ok:false,error}));
 let waiting=false;for(let n=0;n<100;n++){const row=(await seed.query('select wait_event_type from pg_stat_activity where pid=$1',[pid])).rows[0];if(row?.wait_event_type==='Lock'){waiting=true;break;}await new Promise(done=>setTimeout(done,20));}
 check(waiting,'configuration save waits for the competing disconnect transaction');await holder.query('commit');const result=await pending;check(!result.ok&&result.error.code==='40001','a completed disconnect prevents stale consent saving');
 const expiring=(await begin(a,'4'.repeat(64),2,id(974))).rows[0].value;await a.query('select public.claim_google_mail_connection($1,$2,$3)',['4'.repeat(64),appHash,callback]);
 await seed.query("update app_private.fulfillment_google_mail_authorizations set lease_until=clock_timestamp()+interval '2 seconds' where id=$1",[expiring.authorization_id]);
 await holder.query('begin');await holder.query("select pg_advisory_xact_lock(hashtextextended('staff_mail_connection',0))");
 const expiringSave=save(w1,expiring.authorization_id).then(r=>({ok:true,r}),error=>({ok:false,error}));
 let expiryWaiting=false;for(let n=0;n<100;n++){const row=(await seed.query('select wait_event_type from pg_stat_activity where pid=$1',[pid])).rows[0];if(row?.wait_event_type==='Lock'){expiryWaiting=true;break;}await new Promise(done=>setTimeout(done,20));}
 check(expiryWaiting,'consent save waits behind the sender lock before its short lease expires');
 await seed.query('select pg_sleep(2.1)');await holder.query('commit');const expired=await expiringSave;
 check(!expired.ok&&expired.error.code==='42501','a consent lease that expires while waiting cannot restore a sender');
 const third=(await begin(a,'3'.repeat(64),2,id(973))).rows[0].value;await a.query('select public.claim_google_mail_connection($1,$2,$3)',['3'.repeat(64),appHash,callback]);
 await holder.query('reset role');await holder.query('begin');await holder.query("update public.fulfillment_provider_members set status='disabled' where provider_id=$1 and user_id=$2",[f.provider,f.manager]);
 await assert.rejects(()=>save(w1,third.authorization_id),e=>e.code==='40001');checks++;await holder.query('commit');await assert.rejects(()=>save(w1,third.authorization_id),e=>e.code==='42501');checks++;
 const connection=(await seed.query('select version,enabled,credential from app_private.fulfillment_staff_mail_connection')).rows[0];check(connection.version===2&&!connection.enabled&&connection.credential===null,'neither stale consent nor a revoked administrator can restore the sender');
 check(Number((await seed.query('select count(*) n from public.payment_transactions')).rows[0].n)===0,'no payment or successful provider event is fabricated');
 check(Number((await seed.query('select count(*) n from public.fulfillment_client_members')).rows[0].n)===2,'OAuth setup grants no company membership');
 succeeded=true;console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false,real_google_request:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});if(!succeeded)process.exitCode=1;}
