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
const root=await mkdtemp(join(tmpdir(),'solseal-message-notifications-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-message-notifications-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 await cluster.initialise();await cluster.start();const seed=await connect();await seed.query('create extension pgcrypto');

 const f=await seedCompanyPriceEditor({exec:s=>seed.query(s),query:(...args)=>seed.query(...args)});
 await seed.query(readFileSync('supabase/proposed-fulfillment-messages.sql','utf8'));await seed.query(readFileSync('supabase/proposed-message-notifications.sql','utf8'));
 await f.actor(f.sales);for(let i=0;i<2;i++)await seed.query('select public.post_fulfillment_message($1,null,$2,$3)',[f.client,id(1900+i),'Fictional message '+i]);await seed.query('reset role');
 const ids=(await seed.query('select id::text from app_private.fulfillment_messages order by id')).rows.map(r=>r.id),a=await connect(),b=await connect();
 for(const c of [a,b]){await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.clientOwner,role:'authenticated'})]);}
 const mark=(c,n)=>c.query('select public.mark_fulfillment_messages_read($1,null,$2) value',[f.client,n]);
 const pair=await Promise.all([mark(a,ids[1]),mark(b,ids[0])]);check(pair.every(r=>r.rows[0].value.tenant_id===f.client),'parallel pages save in their actual company');check((await mark(a,ids[0])).rows[0].value.last_read_id===ids[1],'concurrent older page cannot regress read cursor');
 check(Number((await seed.query('select count(*) n from app_private.fulfillment_message_read_positions')).rows[0].n)===1,'one position per user and board');await a.query('begin read only');const h=(await a.query('select public.read_fulfillment_message_notifications() value')).rows[0].value;check(h.total===0,'read-only poll sees completed monotonic position');await a.query('commit');
 for(const table of ['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number((await seed.query('select count(*) n from public.'+table)).rows[0].n)===0,'notifications do not mutate '+table);
 console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
