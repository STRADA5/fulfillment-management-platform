// Native disposable loopback PostgreSQL. No hosted target accepted.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {randomBytes} from 'node:crypto';
import {mkdtemp,rm,lstat} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,dirname,resolve,basename} from 'node:path';
import {seedApprovedSellingFixture} from './helpers/approved-selling-fixture.mjs';
import {id} from './helpers/pos-processor-fixture.mjs';
assert.equal(process.argv.length,2);
const root=await mkdtemp(join(tmpdir(),'solseal-approved-prices-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-approved-prices-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const server=createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const p=server.address().port;server.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'pgdata'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
let checks=0,seed;
const check=(v,m)=>{assert.ok(v,m);checks++;};
async function connection(actor){const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();if(actor){await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor,role:'authenticated'})]);}return c;}
async function query(sql,args=[],actor){const c=await connection(actor);try{return await c.query(sql,args);}finally{await c.end();}}
try{
 await cluster.initialise();await cluster.start();seed=await connection();await seed.query('create extension pgcrypto');
 const f=await seedApprovedSellingFixture({exec:sql=>seed.query(sql),query:(...args)=>seed.query(...args)});
 await seed.query('reset role');for(const file of ['proposed-resale-material-options.sql','proposed-pos-order-shipping.sql','proposed-pos-order-shipping-routines.sql'])await seed.query(readFileSync('supabase/'+file,'utf8'));await seed.end();seed=null;
 const quote=(request=id(91000),mode='retail')=>query("select public.pos_quote_approved($1,$2,$3,'local_handover','US','NV',$4,0,$5,null,$6,$7,1,$8,$9) value",[f.tenant,f.register,f.location,JSON.stringify(f.lines),JSON.stringify({name:'Fictional race customer',email:'fictional@example.test'}),mode,f.book,f.prices[mode].six*2,request],f.owner).then(r=>r.rows[0].value);
 const pair=await Promise.all([quote(),quote()]);check(pair[0].quote_id===pair[1].quote_id,'simultaneous retries return one approved quote');
 check(Number((await query('select count(*) n from app_private.fulfillment_approved_pos_quotes')).rows[0].n)===1,'one immutable price evidence record');
 const holder=await connection();try{
  await holder.query('begin');await holder.query('update app_private.fulfillment_selling_price_variants set version=version+1 where variant_id=$1',[f.variant]);
  await assert.rejects(()=>quote(id(91001)),e=>e.code==='40001');checks++;await holder.query('rollback');
  await holder.query('begin');await holder.query("update public.product_variants set option_values='{\"fulfillment_offer_kind\":\"with_materials\"}' where id=$1",[f.variant]);
  await assert.rejects(()=>quote(id(91007)),e=>e.code==='40001');checks++;await holder.query('rollback');
  await holder.query('begin');await holder.query("update public.fulfillment_client_members set status='disabled' where client_tenant_id=$1 and user_id=$2",[f.tenant,f.owner]);
  await assert.rejects(()=>quote(id(91002)),e=>e.code==='40001');checks++;await holder.query('commit');
 }finally{await holder.query('rollback').catch(()=>{});await holder.end();}
 await assert.rejects(()=>quote(id(91003)),e=>e.code==='42501');checks++;
 await query("update public.fulfillment_client_members set status='active' where client_tenant_id=$1 and user_id=$2",[f.tenant,f.owner]);
 const begin=()=>query("select public.begin_pos_online_sale($1,1,$2,'fictional@example.test',$3) value",[pair[0].quote_id,f.stripe,id(91004)],f.owner);
 const sales=await Promise.all([begin(),begin()]);check(sales[0].rows[0].value.sale_id===sales[1].rows[0].value.sale_id,'simultaneous payment handoffs consume one quote');
 check(Number((await query('select count(*) n from public.pos_sales')).rows[0].n)===1,'one sale');
 check(Number((await query('select count(*) n from public.orders')).rows[0].n)===1,'one order');
 check((await query('select quantity_available from public.batches where id=$1',[f.batch])).rows[0].quantity_available===18,'stock deducted exactly once');
 check((await query('select status from public.payment_transactions')).rows.every(p=>p.status==='pending'),'no fabricated paid event');
 await query("select public.configure_pos_shipping_tax_policy($1,'NV','taxable','Fictional reviewed shipping tax',0,$2)",[f.tenant,id(91020)],f.owner);
 const deliveryCustomer={name:'Fictional delivery race',email:'fictional@example.test',address:{line1:'10 Fictional Lane',city:'Example',region:'NV',postal_code:'89501',country:'US'}};
 const shippingQuote=request=>query("select public.pos_quote_with_shipping($1,$2,$3,'shipment','US','NV',$4,0,500,$5,null,'retail',$6,1,8400,$7) value",[f.tenant,f.register,f.location,JSON.stringify(f.lines),JSON.stringify(deliveryCustomer),f.book,request],f.owner).then(r=>r.rows[0].value);
 const deliveryPair=await Promise.all([shippingQuote(id(91021)),shippingQuote(id(91021))]);check(deliveryPair[0].quote_id===deliveryPair[1].quote_id,'delivery retry produces one quote');check(deliveryPair[0].total_cents===9790,'reviewed delivery total includes shipping and configured tax once');
 const beginDelivery=()=>query("select public.begin_pos_online_sale($1,1,$2,'fictional@example.test',$3) value",[deliveryPair[0].quote_id,f.stripe,id(91022)],f.owner);
 const deliverySales=await Promise.all([beginDelivery(),beginDelivery()]);check(deliverySales[0].rows[0].value.sale_id===deliverySales[1].rows[0].value.sale_id,'delivery handoff creates one sale');
 check((await query('select quantity_available from public.batches where id=$1',[f.batch])).rows[0].quantity_available===16,'delivery stock deducted once');
 const waiting=await shippingQuote(id(91023)),taxHolder=await connection();try{
  await taxHolder.query('begin');await taxHolder.query("update app_private.fulfillment_pos_shipping_tax_policies set tax_treatment='exempt',version=version+1 where client_tenant_id=$1 and region='NV'",[f.tenant]);
  await assert.rejects(()=>query("select public.begin_pos_online_sale($1,1,$2,'fictional@example.test',$3) value",[waiting.quote_id,f.stripe,id(91024)],f.owner),e=>e.code==='40001');checks++;await taxHolder.query('rollback');
 }finally{await taxHolder.query('rollback').catch(()=>{});await taxHolder.end();}
 check(Number((await query('select count(*) n from public.orders')).rows[0].n)===2,'uncertain shipping tax cannot create another order');
 const fresh=await quote(id(91005),'tier_2');
 await query("update app_private.fulfillment_selling_price_sellers set status='disabled' where seller_tenant_id=$1",[f.tenant]);
 await assert.rejects(()=>query("select public.begin_pos_online_sale($1,1,$2,'fictional@example.test',$3) value",[fresh.quote_id,f.stripe,id(91006)],f.owner),e=>['40001','42501'].includes(e.code));checks++;
 check(Number((await query('select count(*) n from public.orders')).rows[0].n)===2,'disabled price book cannot be charged through a pending quote');
 console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{await seed?.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
