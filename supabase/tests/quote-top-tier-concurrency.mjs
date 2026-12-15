// Disposable loopback PostgreSQL, fictional identities, no hosted target accepted.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {randomBytes} from 'node:crypto';
import {mkdtemp,rm,lstat} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,dirname,resolve,basename} from 'node:path';
import {editorId as id} from './helpers/company-price-editor-fixture.mjs';
import {prepareQuoteTopTierFixture} from './helpers/quote-top-tier-fixture.mjs';
assert.equal(process.argv.length,2);
const root=await mkdtemp(join(tmpdir(),'solseal-quote-top-tier-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-quote-top-tier-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 await cluster.initialise();await cluster.start();const seed=await connect();await seed.query('create extension pgcrypto');

 const f=await prepareQuoteTopTierFixture({exec:s=>seed.query(s),query:(...args)=>seed.query(...args)});await seed.query(readFileSync('supabase/proposed-quote-top-tier.sql','utf8'));await seed.query("create table app_private.fulfillment_staff_mail_connection(singleton boolean primary key,sender text,credential jsonb,version integer,enabled boolean,verified_at timestamptz);");await seed.query(readFileSync('supabase/proposed-client-quote-mail.sql','utf8'));await seed.query("insert into app_private.fulfillment_staff_mail_connection values(true,'sender@example.invalid','{\"version\":2}',1,true,now())");
 const a=await connect(),b=await connect(),holder=await connect();for(const c of [a,b]){await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.manager,role:'authenticated'})]);}
 const data={customer_name:'Fictional quote customer',customer_email:'fictional@example.invalid',notes:'',reviewed:true,named_sheet:f.namedReference,lines:[{source_index:0,units_per_pack:6,quantity:2,unit_price_cents:12500}]},create=(c,key=id(2500))=>c.query('select public.create_fulfillment_client_quote($1,$2,1,$3,$4,$5) value',[f.supplier,f.book,'top_tier',key,JSON.stringify(data)]);
 const saves=await Promise.allSettled([create(a),create(b)]),good=saves.filter(r=>r.status==='fulfilled');check(good.length>=1,'one original quote save succeeds');for(const r of saves.filter(r=>r.status==='rejected'))check(r.reason.code==='40001','busy quote is explicit');const q=good[0].value.rows[0].value;check((await create(b)).rows[0].value.id===q.id,'save retry returns original quote');check(Number((await seed.query('select count(*) n from app_private.fulfillment_client_quotes')).rows[0].n)===1,'one immutable quote');
 const begin=(c,key)=>c.query('select public.begin_fulfillment_quote_email($1,$2,$3,false,false) value',[f.supplier,q.id,key]);const attempts=await Promise.allSettled([begin(a,id(2501)),begin(b,id(2502))]),prepared=attempts.filter(r=>r.status==='fulfilled'&&r.value.rows[0].value.state==='prepared');check(prepared.length===1,'one quote email attempt prepared');for(const r of attempts.filter(r=>r.status==='rejected'))check(r.reason.code==='40001','busy email request is explicit');const attempt=prepared[0].value.rows[0].value.attempt_id;check(Number((await seed.query('select count(*) n from app_private.fulfillment_quote_mail_attempts')).rows[0].n)===1,'no duplicate queued email');
 for(const c of [a,b]){await c.query('reset role;set role service_role');await c.query("select set_config('request.jwt.claim.role','service_role',false)");}const claims=await Promise.allSettled([a.query('select public.acquire_fulfillment_quote_email($1) value',[attempt]),b.query('select public.acquire_fulfillment_quote_email($1) value',[attempt])]);check(claims.filter(r=>r.status==='fulfilled'&&r.value.rows[0].value.acquired).length===1,'only one worker may send');for(const r of claims.filter(r=>r.status==='rejected'))check(r.reason.code==='40001','busy worker is explicit');await a.query("select public.finish_fulfillment_quote_email($1,'sent','gmail:abc123')",[attempt]);check((await seed.query('select result from app_private.fulfillment_client_quotes where id=$1',[q.id])).rows[0].result.subtotal_cents===25000,'email does not alter saved quote total');
 await holder.query('begin');await holder.query("select 1 from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and plan_key='top-tier' and version=2 for update",[f.client]);await a.query('reset role;set role authenticated');await a.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.manager,role:'authenticated'})]);await assert.rejects(()=>create(a,id(2509)),e=>e.code==='40001');checks++;await holder.query('rollback');
 for(const table of ['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number((await seed.query('select count(*) n from public.'+table)).rows[0].n)===0,'quotes do not mutate '+table);
 console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
