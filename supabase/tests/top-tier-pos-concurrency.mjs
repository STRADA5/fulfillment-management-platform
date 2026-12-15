// Disposable loopback PostgreSQL, fictional identities, no hosted target accepted.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {randomBytes} from 'node:crypto';
import {mkdtemp,rm,lstat} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,dirname,resolve,basename} from 'node:path';
import {id} from './helpers/pos-processor-fixture.mjs';
import {prepareTopTierPosFixture} from './helpers/top-tier-pos-fixture.mjs';
assert.equal(process.argv.length,2);
const root=await mkdtemp(join(tmpdir(),'solseal-top-tier-pos-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-top-tier-pos-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 await cluster.initialise();await cluster.start();const seed=await connect();await seed.query('create extension pgcrypto');


 const f=await prepareTopTierPosFixture({exec:s=>seed.query(s),query:(...args)=>seed.query(...args)}),a=await connect(),b=await connect(),holder=await connect();
 for(const c of [a,b]){await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.owner,role:'authenticated'})]);}
 const input={name:'Fictional concurrent customer',email:'fictional@example.invalid'},create=(c,key=id(97000))=>c.query("select public.pos_quote_with_named_sheet($1,$2,$3,'local_handover','US','NV',$4,0,0,$5,null,'top_tier',$6,1,19800,$7,$8)value",[f.tenant,f.register,f.location,JSON.stringify(f.lines),JSON.stringify(input),f.book,key,JSON.stringify(f.namedReference)]);
 const outcomes=await Promise.allSettled([create(a),create(b)]),successes=outcomes.filter(r=>r.status==='fulfilled');check(successes.length>=1,'one original save succeeds');for(const r of outcomes.filter(r=>r.status==='rejected'))check(['40001','40P01'].includes(r.reason.code),'competing transaction is explicitly retryable');const original=successes[0].value.rows[0].value;check((await create(b)).rows[0].value.quote_id===original.quote_id,'same request recovers original quote');check(Number((await seed.query('select count(*)n from public.pos_quotes')).rows[0].n)===1,'one quote persisted');
 await holder.query('begin');await holder.query("select pg_advisory_xact_lock(hashtextextended('named-price-sheet:'||$1||':top-tier',0))",[f.tenant]);await assert.rejects(()=>create(a,id(97001)),e=>e.code==='40001');checks++;
 await assert.rejects(()=>a.query("select public.begin_pos_online_sale($1,1,$2,'fictional@example.invalid',$3)value",[original.quote_id,f.stripe,id(97002)]),e=>e.code==='40001');checks++;await holder.query('rollback');
 await holder.query('begin');await holder.query("select pg_advisory_xact_lock_shared(hashtextextended('named-price-sheet:'||$1||':top-tier',0))",[f.tenant]);
 await assert.rejects(()=>seed.query("insert into app_private.fulfillment_named_price_sheets(owner_tenant_id,plan_key,version,currency,rows,source_sha256,approval_reference) values($1,'top-tier',2,'USD',$2,repeat('f',64),'Fictional competing revision')",[f.tenant,JSON.stringify(f.namedRows)]),e=>e.code==='40001');checks++;await holder.query('rollback');
 await holder.query('begin');await holder.query("select 1 from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and plan_key='top-tier'and version=1 for update",[f.tenant]);await assert.rejects(()=>create(a,id(97003)),e=>e.code==='40001');checks++;await holder.query('rollback');
 for(const t of ['orders','payment_transactions'])check(Number((await seed.query('select count(*)n from public.'+t)).rows[0].n)===0,'rejected checkout creates no '+t);
 check(Number((await seed.query('select quantity_available n from public.batches where id=$1',[f.batch])).rows[0].n)===20,'quote/blocked consumption leave stock unchanged');
 console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
