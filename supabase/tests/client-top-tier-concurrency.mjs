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
import {prepareClientTopTierFixture} from './helpers/client-top-tier-fixture.mjs';
assert.equal(process.argv.length,2);
const root=await mkdtemp(join(tmpdir(),'solseal-client-top-tier-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-client-top-tier-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 await cluster.initialise();await cluster.start();const seed=await connect();await seed.query('create extension pgcrypto');

 const db={exec:s=>seed.query(s),query:(...args)=>seed.query(...args)},f=await prepareClientTopTierFixture(db);await seed.query(readFileSync('supabase/proposed-client-top-tier-plans.sql','utf8'));
 const readOnly=await connect();await readOnly.query('set role authenticated');await readOnly.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.manager,role:'authenticated'})]);await readOnly.query('begin read only');await assert.rejects(()=>readOnly.query('select public.read_client_price_plan_options($1)',[f.provider]),e=>e.code==='25006');checks++;await readOnly.query('rollback');
 await seed.query(readFileSync('supabase/proposed-client-top-tier-plan-readonly.sql','utf8'));await readOnly.query('begin read only');check((await readOnly.query('select public.read_client_price_plan_options($1) value',[f.provider])).rows[0].value.top_tier_available,'read-only manager plans available');await readOnly.query('rollback');await readOnly.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.outsider,role:'authenticated'})]);await readOnly.query('begin read only');await assert.rejects(()=>readOnly.query('select public.read_client_price_plan_options($1)',[f.provider]),e=>e.code==='42501');checks++;await readOnly.query('rollback');
 const a=await connect(),b=await connect();for(const c of [a,b]){await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.manager,role:'authenticated'})]);}
 const save=(c,key,mode='top_tier')=>c.query('select public.set_client_selling_price($1,$2,$3,1,$4) value',[f.provider,f.client,mode,key]);
 const original=await Promise.allSettled([save(a,id(7950)),save(b,id(7950))]),ok=original.filter(x=>x.status==='fulfilled');check(ok.length>=1,'one reviewed original succeeds');for(const x of original.filter(x=>x.status==='rejected'))check(['40001'].includes(x.reason.code),'competing original returns busy');const receipt=ok[0].value.rows[0].value;
 check((await save(a,id(7950))).rows[0].value.version===receipt.version,'lost response replays original version');check(receipt.book_id===f.sourceBook&&receipt.price_mode==='top_tier','exact current source used');check(Number((await seed.query("select count(*) n from app_private.fulfillment_selling_price_events where event_kind='client_price_assigned'")).rows[0].n)===1,'one pricing audit event');
 await assert.rejects(()=>save(b,id(7951),'tier_2'),e=>e.code==='40001');checks++;
 const details={company_name:'Fictional Concurrent Customer',slug:'fictional-concurrent-customer',owner_email:'new-owner@example.test',contact_email:'desk@example.test',timezone:'America/Chicago',parent_company:'',phone:'',address:{line1:'',line2:'',city:'',region:'',postal_code:'',country:'US'}};
 const create=c=>c.query("select public.create_fulfillment_client_with_prices($1,$2,'top_tier',$3) value",[f.provider,JSON.stringify(details),id(7952)]);const pair=await Promise.allSettled([create(a),create(b)]),good=pair.filter(x=>x.status==='fulfilled');check(good.length>=1,'one original workspace succeeds');for(const x of pair.filter(x=>x.status==='rejected'))check(x.reason.code==='40001','workspace race is explicit');const created=good[0].value.rows[0].value;
 check((await create(b)).rows[0].value.workspace.client_tenant_id===created.workspace.client_tenant_id,'same workspace after interruption');check(Number((await seed.query('select count(*) n from app_private.fulfillment_client_onboardings')).rows[0].n)===1,'one owner invitation, not duplicates');
 for(const table of ['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number((await seed.query('select count(*) n from public.'+table)).rows[0].n)===0,'no '+table+' writes');
 console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
