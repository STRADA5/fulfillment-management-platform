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
const root=await mkdtemp(join(tmpdir(),'solseal-company-prices-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-company-prices-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 await cluster.initialise();await cluster.start();const seed=await connect();await seed.query('create extension pgcrypto');
 const f=await seedCompanyPriceEditor({exec:s=>seed.query(s),query:(...args)=>seed.query(...args)});
 await seed.query('create table app_private.client_brand_profiles(tenant_id uuid primary key,version integer,details jsonb,logo_id uuid)');
 await seed.query(readFileSync('supabase/proposed-branded-order-invoices.sql','utf8'));
 for(const [order,num] of [[id(60),'HISTORICAL'],[id(61),'IN-FULFILLMENT']]){
  await seed.query("insert into public.orders(id,tenant_id,order_number,status,subtotal_cents,total_cents,shipping_address)values($1,$2,$3,'awaiting_payment',10000,10000,'{\"name\":\"Fictional buyer\"}')",[order,f.client,num]);
  await seed.query("insert into public.order_items(id,tenant_id,order_id,product_name,sku,quantity,unit_price_cents,total_cents)values($1,$2,$3,'Synthetic supply','SYN',1,10000,10000)",[order===id(60)?id(62):id(63),f.client,order]);
 }
 const a=await connect(),b=await connect(),holder=await connect();
 const actor=async(c,u)=>{await c.query('set role authenticated');await c.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:u,role:'authenticated'})]);};
 await Promise.all([a,b].map(c=>actor(c,f.clientOwner)));
 const readInvoice=async order=>(await a.query('select public.read_fulfillment_order_invoice($1,$2) value',[f.client,order])).rows[0].value;
 const preview=await readInvoice(id(60));await a.query('select public.issue_fulfillment_order_invoice($1,$2,$3,$4)',[f.client,id(60),JSON.stringify(preview.source),id(64)]);
 const invoiceBefore=await readInvoice(id(60)),currentBefore=await readInvoice(id(61));
 const rows=async()=>JSON.stringify((await seed.query('select to_jsonb(o) value from public.orders o order by id')).rows);
 const items=async()=>JSON.stringify((await seed.query('select to_jsonb(i) value from public.order_items i order by id')).rows);
 const beforeRows=await rows(),beforeItems=await items();
 const save=(c,request,book=f.book,version=1,change=f.change(9000))=>c.query('select public.save_company_price_revision($1,$2,$3,$4,$5) value',[f.client,book,version,request,JSON.stringify(change)]);
 const pair=await Promise.allSettled([save(a,id(70)),save(b,id(70))]);const good=pair.filter(r=>r.status==='fulfilled');check(good.length>=1,'one concurrent original save succeeds');
 for(const r of pair.filter(r=>r.status==='rejected'))check(r.reason.code==='40001','busy original retry is safe');
 const first=good[0].value.rows[0].value,retry=(await save(b,id(70))).rows[0].value;check(first.book_id===retry.book_id&&first.cost_version===retry.cost_version,'response loss replays one revision');
 const edited=f.change(9000);edited.cost_version=1;edited.retail.prices.ten=20000;edited.rules.retail.ten.numerator=20000;
 const competing=await Promise.allSettled([save(a,id(71),first.book_id,2,edited),save(b,id(72),first.book_id,2,edited)]);
 check(competing.filter(r=>r.status==='fulfilled').length===1,'one competing reviewer wins');check(competing.find(r=>r.status==='rejected').reason.code==='40001','stale reviewer cannot overwrite');
 const second=competing.find(r=>r.status==='fulfilled').value.rows[0].value;
 check(await rows()===beforeRows&&await items()===beforeItems,'existing orders and item prices remain byte-for-byte unchanged');
 assert.deepEqual(await readInvoice(id(60)),invoiceBefore);checks++;assert.deepEqual(await readInvoice(id(61)),currentBefore);checks++;
 await holder.query('begin');await holder.query("update public.fulfillment_client_members set status='disabled' where client_tenant_id=$1 and user_id=$2",[f.client,f.clientOwner]);
 const latest={...edited,cost_version:2};await assert.rejects(()=>save(a,id(73),second.book_id,3,latest),e=>e.code==='40001');checks++;await holder.query('commit');
 await assert.rejects(()=>save(a,id(70)),e=>e.code==='42501');checks++;
 check(Number((await seed.query("select count(*) n from app_private.fulfillment_selling_price_events where event_kind='company_price_revision'")).rows[0].n)===2,'one immutable audit event per successful save');
 console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false,existing_issued_and_current_invoices_unchanged:true}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
