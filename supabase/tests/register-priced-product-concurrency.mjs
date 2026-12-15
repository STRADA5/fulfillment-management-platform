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
const root=await mkdtemp(join(tmpdir(),'solseal-priced-products-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-priced-products-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 await cluster.initialise();await cluster.start();const seed=await connect();await seed.query('create extension pgcrypto');

 const f=await seedCompanyPriceEditor({exec:s=>seed.query(s),query:(...args)=>seed.query(...args)},{beforeEditor:async d=>{for(const name of ['proposed-opening-inventory-review.sql','proposed-inventory-categories.sql'])await d.exec(readFileSync('supabase/'+name,'utf8'));}});
 for(const name of ['proposed-company-product-creation.sql','proposed-company-product-publication.sql','proposed-company-product-optional-retail.sql','proposed-register-priced-product.sql'])await seed.query(readFileSync('supabase/'+name,'utf8'));
 const a=await connect(),b=await connect(),holder=await connect();for(const c of [a,b]){await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.clientOwner,role:'authenticated'})]);}
 const data={retail_index:0,wholesale_index:0,category:'peptides',classification:'research_only',unit_label:'Vial',requires_age_gate:false,packs:[1,6,10,12],reviewed:true};const add=(c,key=id(2200),d=data)=>c.query('select public.register_priced_company_product($1,$2,1,$3,$4) value',[f.client,f.book,key,JSON.stringify(d)]);
 const pair=await Promise.allSettled([add(a),add(b)]),good=pair.filter(r=>r.status==='fulfilled');check(good.length>=1,'one original registration succeeds');for(const r of pair.filter(r=>r.status==='rejected'))check(r.reason.code==='40001','busy request is explicit');const receipt=good[0].value.rows[0].value;check((await add(b)).rows[0].value.product.product_id===receipt.product.product_id,'retry returns original product');check(Number((await seed.query('select count(*) n from public.products')).rows[0].n)===1,'one product only');check(Number((await seed.query('select count(*) n from app_private.fulfillment_selling_price_books')).rows[0].n)===1,'no price book revision');await assert.rejects(()=>add(a,id(2201)),e=>e.code==='23505');checks++;
 await holder.query('begin');await holder.query('update app_private.fulfillment_selling_price_sellers set version=version+1 where seller_tenant_id=$1',[f.client]);await assert.rejects(()=>add(a,id(2202),{...data,retail_index:1,wholesale_index:null}),e=>e.code==='40001');checks++;await holder.query('commit');await assert.rejects(()=>add(a,id(2202),{...data,retail_index:1,wholesale_index:null}),e=>e.code==='40001');checks++;
 for(const table of ['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number((await seed.query('select count(*) n from public.'+table)).rows[0].n)===0,'registration does not mutate '+table);
 console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
