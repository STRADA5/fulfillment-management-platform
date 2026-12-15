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
import {prepareQuoteAcceptanceFixture} from './helpers/quote-acceptance-fixture.mjs';
assert.equal(process.argv.length,2);
const root=await mkdtemp(join(tmpdir(),'solseal-accepted-invoices-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-accepted-invoices-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 await cluster.initialise();await cluster.start();const seed=await connect();await seed.query('create extension pgcrypto');
 const f=await prepareQuoteAcceptanceFixture({query:(q,v)=>seed.query(q,v),exec:q=>seed.query(q)});for(const d of JSON.parse(readFileSync('tmp/quote-invoice-current-functions.json','utf8')))await seed.query(d.definition+';');await seed.query(readFileSync('supabase/proposed-accepted-quote-invoices.sql','utf8'));await seed.query("insert into app_private.fulfillment_quote_invoice_settings(tenant_id,enabled,enabled_from,approval_reference)values($1,true,'2000-01-01','Fictional concurrent approval')",[f.supplier]);const q=await f.create(9800),hash='e'.repeat(64);await f.offer(q,9801,hash);
 const a=await connect(),b=await connect(),holder=await connect();
 const service=async c=>{await c.query("reset role;set role service_role;select set_config('request.jwt.claim.role','service_role',false)");};await service(a);await service(b);
 const accept=c=>c.query('select public.accept_emailed_fulfillment_quote($1)value',[hash]);
 const results=await Promise.allSettled([accept(a),accept(b)]);check(results.some(r=>r.status==='fulfilled'&&r.value.rows[0].value.state==='accepted'),'one acceptance wins');for(const r of results.filter(r=>r.status==='rejected'))check(r.reason.code==='40001','busy acceptance is explicit');
 check((await accept(b)).rows[0].value.newly_accepted===false,'retry replays original acceptance');await seed.query('reset role');check(Number((await seed.query('select count(*)n from app_private.fulfillment_quote_acceptances')).rows[0].n)===1,'one acceptance across concurrent recipients');
 check(Number((await seed.query('select count(*)n from app_private.fulfillment_accepted_quote_invoices')).rows[0].n)===1,'one unpaid invoice across concurrent acceptance clicks');
 const claim=c=>c.query('select public.acquire_quote_acceptance_notification($1,false,false)value',[q.id]);const claims=await Promise.allSettled([claim(a),claim(b)]);check(claims.filter(r=>r.status==='fulfilled'&&r.value.rows[0].value.acquired).length===1,'one owner notification send acquired');for(const r of claims.filter(r=>r.status==='rejected'))check(r.reason.code==='40001','busy notification explicit');
 const attempt=claims.find(r=>r.status==='fulfilled'&&r.value.rows[0].value.acquired).value.rows[0].value.attempt_id;await a.query("select public.finish_quote_acceptance_notification($1,'sent','gmail:abc123')",[attempt]);check((await claim(b)).rows[0].value.acquired===false,'sent notification cannot reacquire');
 const next=await f.create(9810);const h2='f'.repeat(64);await f.offer(next,9811,h2);
 await holder.query('begin');await holder.query('select 1 from app_private.fulfillment_client_quotes where id=$1 for update',[next.id]);await assert.rejects(()=>a.query('select public.accept_emailed_fulfillment_quote($1)value',[h2]),e=>e.code==='40001');checks++;await holder.query('rollback');
 await f.actor(f.manager);await f.value('select public.set_fulfillment_quote_deleted($1,$2,true,0,$3)value',[f.supplier,next.id,f.id(9812)]);check((await a.query('select public.accept_emailed_fulfillment_quote($1)value',[h2])).rows[0].value.state==='unavailable','deleted offer cannot pass acceptance after lock release');
 await seed.query('reset role');for(const t of['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number((await seed.query('select count(*)n from public.'+t)).rows[0].n)===0,'acceptance does not mutate '+t);
 console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
