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
const root=await mkdtemp(join(tmpdir(),'solseal-company-products-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-company-products-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 await cluster.initialise();await cluster.start();const seed=await connect();await seed.query('create extension pgcrypto');

 const f=await seedCompanyPriceEditor({exec:s=>seed.query(s),query:(...args)=>seed.query(...args)},{beforeEditor:async d=>{for(const name of ['proposed-opening-inventory-review.sql','proposed-inventory-categories.sql'])await d.exec(readFileSync('supabase/'+name,'utf8'));}});
 for(const name of ['proposed-company-product-creation.sql','proposed-company-product-publication.sql','proposed-company-product-optional-retail.sql'])await seed.query(readFileSync('supabase/'+name,'utf8'));
 const a=await connect(),b=await connect(),holder=await connect();
 const actor=async(c)=>{await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.clientOwner,role:'authenticated'})]);};await Promise.all([a,b].map(actor));
 const data={name:'Fictional supplies',family_code:'SUPPLY',category:'medical-supplies',classification:'other_regulated',unit_label:'Box',unit_cost_cents:300,specification:'',requires_age_gate:false,reviewed:true,packs:[{units_per_pack:1,retail_cents:null,tier_2_cents:900,tier_3_cents:null}]};
 const add=(c,request,book=f.book,version=1,d=data)=>c.query('select public.add_fulfillment_company_product($1,$2,$3,$4,$5) value',[f.client,book,version,request,JSON.stringify(d)]);
 const pair=await Promise.allSettled([add(a,id(700)),add(b,id(700))]),good=pair.filter(r=>r.status==='fulfilled');check(good.length>=1,'one original product save succeeds');for(const r of pair.filter(r=>r.status==='rejected'))check(r.reason.code==='40001','busy original request may be safely retried');
 const saved=good[0].value.rows[0].value,retry=(await add(b,id(700))).rows[0].value;check(saved.product.product_id===retry.product.product_id,'one product is created after a concurrent retry');
 check(Number((await seed.query('select count(*) n from public.products')).rows[0].n)===1,'concurrent original saves leave one product');
 const review=async c=>(await c.query('select public.read_fulfillment_product_publication($1,$2) value',[f.client,saved.product.product_id])).rows[0].value;
 const first=await review(a);check(first.pricing_mode==='approved_book','native catalog review uses approved package prices');
 await holder.query('begin');await holder.query('update app_private.fulfillment_selling_price_sellers set version=version+1 where seller_tenant_id=$1',[f.client]);
 await assert.rejects(()=>review(a),e=>e.code==='40001');checks++;await holder.query('commit');
 const inspection={reference:'FICTIONAL-REVIEW',notes:'Synthetic product and package prices checked',identity_checked:true,prices_checked:true,compliance_checked:true};
 const publish=(c,snapshot,key=id(701))=>c.query('select public.mark_fulfillment_product_catalog_ready($1,$2,$3,$4,$5) value',[f.client,saved.product.product_id,JSON.stringify(snapshot),JSON.stringify(inspection),key]);
 await assert.rejects(()=>publish(a,first,id(702)),e=>e.code==='40001');checks++;
 const current=await review(a),p=await Promise.allSettled([publish(a,current),publish(b,current)]),confirmed=p.filter(r=>r.status==='fulfilled');check(confirmed.length>=1,'one concurrent catalog confirmation succeeds');for(const r of p.filter(r=>r.status==='rejected'))check(r.reason.code==='40001','busy confirmation retains an explicit retry');
 const confirmation=confirmed[0].value.rows[0].value,replayed=(await publish(b,current)).rows[0].value;check(confirmation.publication_event_id===replayed.publication_event_id,'lost catalog reply reuses one immutable event');
 check(Number((await seed.query('select count(*) n from app_private.fulfillment_product_publication_events')).rows[0].n)===1,'one catalog activation audit event');
 await holder.query('begin');await holder.query("update public.fulfillment_client_members set status='disabled' where client_tenant_id=$1 and user_id=$2",[f.client,f.clientOwner]);await assert.rejects(()=>publish(a,current),e=>e.code==='42501'||e.code==='40001');checks++;await holder.query('commit');await assert.rejects(()=>publish(a,current),e=>e.code==='42501');checks++;
 for(const table of ['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number((await seed.query('select count(*) n from public.'+table)).rows[0].n)===0,'product publication does not mutate '+table);
 console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
