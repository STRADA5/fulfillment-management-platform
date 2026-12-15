// Disposable in-memory PostgreSQL only; no supplied URL, credentials or targets.
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync,readdirSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname,basename} from 'node:path';
import {createServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const native=process.argv.length===3&&process.argv[2]==='--native';
assert.ok(process.argv.length===2||native,'Only disposable native mode is accepted.');
let cluster,clusterRoot,main;
let db;
if(native){
 const {default:EmbeddedPostgres}=await import('embedded-postgres');
 clusterRoot=await mkdtemp(join(tmpdir(),'solseal-purchasing-test-'));
 const port=await new Promise((done,reject)=>{const server=createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const p=server.address().port;server.close(()=>done(p));});});
 cluster=new EmbeddedPostgres({databaseDir:join(clusterRoot,'pgdata'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
 await cluster.initialise();await cluster.start();main=cluster.getPgClient('postgres','127.0.0.1');await main.connect();
 db={query:(...args)=>main.query(...args),exec:sql=>main.query(sql),close:()=>main.end()};
}else db=new PGlite({extensions:{pgcrypto}});
const root=new URL('../',import.meta.url), read=p=>readFileSync(new URL(p,root),'utf8');
const id=n=>`fae50000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const q=(sql,args=[])=>db.query(sql,args);
let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
const actor=async n=>{await db.exec(`reset role;set role authenticated;set request.jwt.claim.role='authenticated'`);await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(n),role:'authenticated'})]);};
const admin=()=>db.exec('reset role');
const call=async(sql,args=[]) => (await q(`select ${sql} value`,args)).rows[0].value;
const fails=async(sql,args,code)=>{await assert.rejects(()=>call(sql,args),e=>e.code===code);checks++;};
try{
 await db.exec(read('tests/auth-shim.sql'));
 for(const file of readdirSync(new URL('migrations/',root)).filter(n=>n.endsWith('.sql')).sort())await db.exec(read(`migrations/${file}`));
 await db.exec(read('proposed-client-purchasing.sql'));console.log('Purchasing migration installed in disposable PostgreSQL.');
 for(const n of [1,2,3]){await q('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[id(n),`user${n}@example.test`]);await q('insert into profiles(id,email) values($1,$2)',[id(n),`user${n}@example.test`]);}
 for(const [n,name] of [[10,'Supplier'],[11,'Client'],[12,'Other client']]){
  await q('insert into tenants(id,name,slug,support_email) values($1,$2,$3,$4)',[id(n),name,`purchase-${n}`,`desk${n}@example.test`]);
  await q('insert into fulfillment_client_entitlements(client_tenant_id,activated_by) values($1,$2)',[id(n),id(1)]);
  await q("insert into fulfillment_client_members(id,client_tenant_id,user_id,role,created_by) values($1,$2,$3,'client_owner',$4)",[id(n+10),id(n),id(n===10?1:n===11?2:3),id(1)]);
 }
 await q("insert into fulfillment_location_addresses(id,name,line1,city,region,postal_code) values($1,'Synthetic','1 Fictional Way','Reno','NV','89501')",[id(30)]);
 for(const [loc,tenant,member,user] of [[31,10,20,1],[32,11,21,2]]){
  await q("insert into fulfillment_locations(id,client_tenant_id,kind,code,name,timezone,address_id,created_by) values($1,$2,'store',$3,'Synthetic receiving','America/Chicago',$4,$5)",[id(loc),id(tenant),`TEST-${loc}`,id(30),id(user)]);
  await q("insert into fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by) values($1,'client',$2,'receiver',$3)",[id(loc),id(member),id(user)]);
 }
 for(const [prod,tenant,user,code] of [[40,10,1,'SOURCE'],[41,11,2,'TARGET']]){
  await q("insert into products(id,tenant_id,name,slug,classification) values($1,$2,'Synthetic product',$3,'cosmetic')",[id(prod),id(tenant),code.toLowerCase()]);
  await q('insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by) values($1,$2,$3,$4)',[id(prod),id(tenant),code,id(user)]);
  for(const size of [6,10]){const variant=id(prod*10+size),sku=`${code}-K${size}`;await q("insert into product_variants(id,tenant_id,product_id,sku,name,status,public_visible) values($1,$2,$3,$4,'Synthetic pack','hidden',false)",[variant,id(tenant),id(prod),sku]);await q('insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by) values($1,$2,$3,$4,$5)',[variant,id(prod),size,sku,id(user)]);}
 }
 await q('insert into bulk_buyer_portals(tenant_id,slug,name,enabled) values($1,$2,$3,true)',[id(10),'purchase-supplier','Synthetic supplier']);
 await q("insert into customers(id,tenant_id,email) values($1,$2,'user2@example.test')",[id(50),id(10)]);
 await q("insert into customer_addresses(id,tenant_id,customer_id,line1,city,region,postal_code) values($1,$2,$3,'1 Fictional Way','Reno','NV','89501')",[id(51),id(10),id(50)]);
 await q("insert into bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,fulfillment_location_id) values($1,$2,$3,$4,'Approved client buyer',true,$5)",[id(52),id(10),id(50),id(51),id(31)]);
 await actor(1);
 const link=await call('propose_client_supplier_account($1,$2,$3,$4)',[id(10),'purchase-11',id(52),id(60)]);eq(link.status,'pending');
 await actor(2);await fails('accept_client_supplier_account($1,$2,1,$3)',[id(11),link.id,id(61)],'42501');
 await admin();eq(Number((await q('select count(*) from bulk_buyer_members')).rows[0].count),0);
 await q('insert into bulk_buyer_members(account_id,user_id) values($1,$2)',[id(52),id(2)]);
 await actor(2);const accepted=await call('accept_client_supplier_account($1,$2,1,$3)',[id(11),link.id,id(61)]);eq(accepted.status,'active');
 eq(await call('accept_client_supplier_account($1,$2,1,$3)',[id(11),link.id,id(61)]),accepted);
 const mapping=await call('map_client_supplier_sku($1,$2,$3,$4,true,$5)',[id(11),link.id,id(410),id(420),id(62)]);
 await fails('map_client_supplier_sku($1,$2,$3,$4,true,$5)',[id(11),link.id,id(410),id(416),id(63)],'23514');
 await admin();
 await q("insert into batches(id,tenant_id,product_id,variant_id,lot_number,status,manufactured_at,expires_at,quantity_received,quantity_available) values($1,$2,$3,$4,'SUPPLIER-LOT','available','2025-01-01','2099-01-01',5,3)",[id(70),id(10),id(40),id(410)]);
 await q("insert into orders(id,tenant_id,customer_id,order_number,status,payment_status,created_at) values($1,$2,$3,'SYNTHETIC-1','shipped','paid',clock_timestamp())",[id(71),id(10),id(50)]);
 await q('insert into order_items(id,tenant_id,order_id,product_id,variant_id,batch_id,product_name,sku,quantity,unit_price_cents,total_cents) values($1,$2,$3,$4,$5,$6,$7,$8,2,100,200)',[id(72),id(10),id(71),id(40),id(410),id(70),'Synthetic product','SOURCE-K10']);
 await q("insert into bulk_buyer_orders(order_id,tenant_id,account_id,requested_by,request_id,request_payload) values($1,$2,$3,$4,$5,'{}')",[id(71),id(10),id(52),id(2),id(73)]);
 await q("insert into shipments(id,tenant_id,order_id,status,shipped_at,tracking_number) values($1,$2,$3,'in_transit',now(),'SYNTHETIC-TRACKING')",[id(74),id(10),id(71)]);
 await actor(2);const workspace=await call('read_client_purchase_workspace($1)',[id(11)]);eq(workspace.incoming.length,1);eq(workspace.incoming[0].package_count,2);eq(workspace.incoming[0].mappings[0].id,mapping.id);
 eq((await call('read_client_purchase_workspace($1,$2)',[id(11),id(999)])).incoming.length,0);
 await actor(3);await fails('read_client_purchase_workspace($1)',[id(11)],'42501');
 await actor(2);
 const receive=(version,total,key,extra={})=>call('receive_client_purchase_packages($1,$2,$3,$4,$5,$6,$7,$8,$9)',[extra.client??id(11),extra.line??id(72),extra.mapping??mapping.id,extra.location??id(32),version,total,extra.labels??true,'Physical synthetic receipt',id(key)]);
 await admin();eq(Number((await q('select count(*) from app_private.client_purchase_receipts')).rows[0].count),0);
 for(const [table,change,restore,error] of [
  ['orders',"payment_status='refunded'","payment_status='paid'",'23514'],
  ['orders',"compliance_hold=true","compliance_hold=false",'23514'],
  ['shipments',"status='returned'","status='in_transit'",'23514'],
  ['shipments',"shipped_at=null","shipped_at=now()",'23514'],
  ['bulk_buyer_accounts','active=false','active=true','42501'],
 ]){await admin();await q(`update ${table} set ${change}`);await actor(2);await assert.rejects(()=>receive(0,1,79),e=>e.code===error);checks++;await admin();await q(`update ${table} set ${restore}`);}
 await q("insert into shipments(id,tenant_id,order_id,status,shipped_at) values($1,$2,$3,'in_transit',now())",[id(75),id(10),id(71)]);
 await actor(2);await assert.rejects(()=>receive(0,1,79),e=>e.code==='23514');checks++;await admin();await q('delete from shipments where id=$1',[id(75)]);
 await actor(2);
 await assert.rejects(()=>receive(0,1,80,{labels:false}),e=>e.code==='22023');checks++;
 await assert.rejects(()=>receive(0,1,80,{location:id(31)}));checks++;
 const first=await receive(0,1,80);eq(first.package_count,1);eq(first.status,'received_into_quarantine');eq(first.source_stock_changed,false);
 eq(await receive(0,1,80),first);await assert.rejects(()=>receive(0,1,81),e=>e.code==='40001');checks++;
 if(native){
  const c1=cluster.getPgClient('postgres','127.0.0.1'),c2=cluster.getPgClient('postgres','127.0.0.1');await c1.connect();await c2.connect();
  try{
   await admin();await q('begin');await q('select 1 from app_private.client_purchase_receiving_totals where source_line_id=$1 for update',[id(72)]);
   const run=async(c,name,key)=>{await c.query("select set_config('application_name',$1,false)",[name]);await c.query("set role authenticated;set request.jwt.claim.role='authenticated'");await c.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(2),role:'authenticated'})]);return c.query('select receive_client_purchase_packages($1,$2,$3,$4,1,2,true,$5,$6) value',[id(11),id(72),mapping.id,id(32),'Concurrent receipt',id(key)]);};
   const pair=Promise.allSettled([run(c1,'purchase-receive-a',90),run(c2,'purchase-receive-b',91)]);
   let blocked=false;for(let i=0;i<200;i++){const r=await q("select count(*) from pg_stat_activity where application_name in('purchase-receive-a','purchase-receive-b') and wait_event_type='Lock'");if(Number(r.rows[0].count)===2){blocked=true;break;}await delay(25);}assert.ok(blocked);await q('commit');
   const outcomes=await pair;eq(outcomes.filter(r=>r.status==='fulfilled').length,1);eq(outcomes.find(r=>r.status==='rejected').reason.code,'40001');
  }finally{await c1.end();await c2.end();}
  await actor(2);eq((await call('read_client_purchase_workspace($1)',[id(11)])).incoming[0].received_packages,2);
 }else{
 await assert.rejects(()=>receive(1,3,82),e=>e.code==='40001');checks++;
 const second=await receive(1,2,83);eq(second.package_count,1);eq(second.total_received,2);
 }
 await admin();eq(Number((await q('select count(*) from app_private.client_purchase_receipts')).rows[0].count),2);
 eq(Number((await q('select sum(quantity_received) from batches where tenant_id=$1 and quantity_available=0 and status=$2',[id(11),'quarantined'])).rows[0].sum),2);
 eq((await q('select quantity_available from batches where id=$1',[id(70)])).rows[0].quantity_available,3);
 eq((await q('select distinct expires_at::text from batches where tenant_id=$1',[id(11)])).rows[0].expires_at,'2099-01-01');
 eq(Number((await q('select count(*) from tenant_members')).rows[0].count),0);
 eq(await call("has_table_privilege('authenticated','app_private.client_purchase_receipts','SELECT,INSERT,UPDATE,DELETE')"),false);
 eq(await call("has_function_privilege('service_role','public.receive_client_purchase_packages(uuid,uuid,uuid,uuid,integer,integer,boolean,text,uuid)','EXECUTE')"),false);
 if(native){
  const contender=cluster.getPgClient('postgres','127.0.0.1');await contender.connect();
  try{
   await admin();await q('begin');await q("update fulfillment_client_members set status='disabled' where id=$1",[id(21)]);
   await contender.query("set role authenticated;set request.jwt.claim.role='authenticated';set application_name='purchase-revocation-race'");await contender.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(2),role:'authenticated'})]);
   const result=Promise.allSettled([contender.query('select receive_client_purchase_packages($1,$2,$3,$4,2,3,true,$5,$6)',[id(11),id(72),mapping.id,id(32),'Revoked actor must not save',id(92)])]);
   let blocked=false;for(let i=0;i<200;i++){const state=await q("select count(*) from pg_stat_activity where application_name='purchase-revocation-race' and wait_event_type='Lock'");if(Number(state.rows[0].count)===1){blocked=true;break;}await delay(25);}assert.ok(blocked);await q('commit');
   const [outcome]=await result;eq(outcome.status,'rejected');eq(outcome.reason.code,'42501');eq(Number((await q('select count(*) from app_private.client_purchase_receipts')).rows[0].count),2);
   await q("update fulfillment_client_members set status='active' where id=$1",[id(21)]);
  }finally{await contender.end();}
 }
 await actor(2);await fails('read_client_purchase_workspace($1)',[id(10)],'42501');
 console.log(`${checks} client purchasing ${native?'native concurrent':'embedded'} PostgreSQL assertions passed. No hosted service contacted.`);
}catch(e){console.error(e.message,e.code,e.where??'');process.exitCode=1;}finally{await db.close();if(cluster){await cluster.stop();assert.equal(dirname(resolve(clusterRoot)),resolve(tmpdir()));assert.ok(basename(clusterRoot).startsWith('solseal-purchasing-test-'));await rm(clusterRoot,{recursive:true,force:true,maxRetries:5,retryDelay:300});}}
