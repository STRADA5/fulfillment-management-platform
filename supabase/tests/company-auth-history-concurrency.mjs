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
const root=await mkdtemp(join(tmpdir(),'solseal-auth-history-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-auth-history-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 await cluster.initialise();await cluster.start();const seed=await connect();await seed.query('create extension pgcrypto');

 const f=await seedCompanyPriceEditor({exec:s=>seed.query(s),query:(...args)=>seed.query(...args)});
 await seed.query("alter table auth.users add column last_sign_in_at timestamptz;create function app_private.client_workspace_available(uuid) returns boolean language sql stable as 'select true';");await seed.query(readFileSync('supabase/proposed-company-auth-history.sql','utf8'));
 const a=await connect(),b=await connect();for(const c of [a,b]){await c.query('set role service_role');await c.query("select set_config('request.jwt.claim.role','service_role',false)");}
 const add=(c,actor=f.clientOwner,event='sign_in',request=id(1800))=>c.query('select public.record_company_auth_history($1,$2,$3) value',[actor,event,request]);
 const pair=await Promise.all([add(a),add(b)]);check(pair.every(r=>r.rows[0].value.recorded),'parallel retries return success');check(pair.filter(r=>r.rows[0].value.replayed).length===1,'one request is original, one replay');check(Number((await seed.query('select count(*) n from app_private.company_auth_history_events')).rows[0].n)===1,'one immutable event');check(Number((await seed.query('select count(*) n from app_private.company_auth_history_scopes')).rows[0].n)===1,'one original company scope');
 const conflict=await Promise.allSettled([add(a,f.clientOwner,'sign_in',id(1801)),add(b,f.clientOwner,'sign_out',id(1801))]);check(conflict.filter(r=>r.status==='fulfilled').length===1,'competing event kinds do not overwrite');check(conflict.find(r=>r.status==='rejected').reason.code==='23505','changed payload rejected');
 await a.query('reset role;set role authenticated');await a.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.clientOwner,role:'authenticated'})]);await a.query('begin read only');const h=(await a.query('select public.read_company_auth_history($1) value',[f.client])).rows[0].value;check(h.events.length===2,'read-only PostgREST transaction reads without write locks');await a.query('commit');
 for(const table of ['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number((await seed.query('select count(*) n from public.'+table)).rows[0].n)===0,'audit does not mutate '+table);
 console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
