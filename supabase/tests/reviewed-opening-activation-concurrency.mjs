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
import {seedCompanyPriceEditor} from './helpers/company-price-editor-fixture.mjs';
assert.equal(process.argv.length,2);
const root=await mkdtemp(join(tmpdir(),'solseal-reviewed-opening-'));
const checkRoot=async()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-reviewed-opening-'));assert.equal((await lstat(root)).isSymbolicLink(),false);};await checkRoot();
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 await cluster.initialise();await cluster.start();const seed=await connect();await seed.query('create extension pgcrypto');
 const adapter={query:(q,v)=>seed.query(q,v),exec:q=>seed.query(q)};
 const f=await seedCompanyPriceEditor(adapter,{beforeEditor:async d=>{for(const file of ['proposed-opening-inventory-review.sql','proposed-inventory-categories.sql'])await d.exec(readFileSync('supabase/'+file,'utf8'));}});
 for(const file of ['proposed-company-product-creation.sql','proposed-company-product-publication.sql','proposed-company-product-optional-retail.sql','proposed-register-priced-product.sql','proposed-reviewed-opening-activation.sql'])await seed.query(readFileSync('supabase/'+file,'utf8'));
 const location=id(7050),address=id(7051);
 await seed.query("insert into public.fulfillment_location_addresses(id,name,line1,city,region,postal_code)values($1,'Fictional warehouse','1 Example Road','Example','FL','00000')",[address]);
 await seed.query("insert into public.fulfillment_locations(id,provider_id,kind,code,name,timezone,address_id,created_by)values($1,$2,'warehouse','NATIVE-OPEN','Fictional warehouse','America/Chicago',$3,$4)",[location,f.provider,address,f.manager]);
 await seed.query("insert into public.fulfillment_location_assignments(location_id,membership_scope,provider_membership_id,role,created_by)select $1,'provider',id,'manager',$2 from public.fulfillment_provider_members where provider_id=$3 and user_id=$2",[location,f.manager,f.provider]);
 const input={source_key:'fictional-concurrent-opening',source_sha256:'a'.repeat(64),supplier_lot_number:'EXAMPLE-LOT',units_per_pack:1,package_count:20,expiration_label:'2096-02',expiration_precision:'month',month_policy:'end_of_month',manufactured_at:null,registration:{book_id:f.book,binding_version:1,retail_index:0,wholesale_index:0,category:'peptides',classification:'research_only',unit_label:'Vial',requires_age_gate:false,packs:[1,6,10,12],reviewed_sources:{retail:f.retail[0],wholesale:f.wholesale[0]}},review:{reference:'FICTIONAL-REVIEW',notes:'Isolated synthetic concurrency test.',counts_checked:true,identity_checked:true,condition_checked:true,expiry_checked:true,prices_checked:true,compliance_checked:true,specification_checked:true,specification_visibility:'customer'}};
 const a=await connect(),b=await connect();
 for(const c of[a,b]){await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.manager,role:'authenticated'})]);}
 const activate=(c,request=id(7060),data=input)=>c.query('select public.activate_reviewed_opening_inventory_line($1,$2,$3,$4,$5)value',[f.supplier,f.provider,location,JSON.stringify(data),request]);
 const results=await Promise.allSettled([activate(a),activate(b)]);
 check(results.some(r=>r.status==='fulfilled'),'one original activation completes');
 for(const r of results.filter(x=>x.status==='rejected'))check(r.reason.code==='40001','concurrent lock contention remains an explicit retry');
 check((await activate(b)).rows[0].value.replayed===true,'lost-response retry returns original stock release');
 await seed.query('reset role');
 for(const table of ['fulfillment_package_receipts','fulfillment_package_quality_events','fulfillment_opening_activation_lines'])check(Number((await seed.query('select count(*)n from app_private.'+table)).rows[0].n)===1,'exactly one '+table);
 check(Number((await seed.query('select count(*)n from public.batches')).rows[0].n)===1,'one canonical batch');
 check(Number((await seed.query('select count(*)n from public.fulfillment_stock_ledger')).rows[0].n)===1,'one stock ledger release');
 await assert.rejects(()=>activate(a,id(7061)),e=>e.code==='23505');checks++;
 await assert.rejects(()=>activate(a,id(7060),{...input,package_count:21}),e=>e.code==='23505');checks++;
 check(Number((await seed.query('select count(*)n from public.fulfillment_stock_ledger')).rows[0].n)===1,'source duplication and changed counts cannot append ledger writes');
 await seed.query("update public.fulfillment_provider_members set status='disabled' where provider_id=$1 and user_id=$2",[f.provider,f.manager]);
 await assert.rejects(()=>activate(a),e=>e.code==='42501');checks++;
 for(const table of ['orders','payment_transactions'])check(Number((await seed.query('select count(*)n from public.'+table)).rows[0].n)===0,'no '+table+' mutations');
 console.log(JSON.stringify({status:'passed',checks,native:true,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}
finally{for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
