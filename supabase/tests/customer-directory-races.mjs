// Fresh native loopback database. No external targets, credentials or arguments.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {randomBytes} from 'node:crypto';
import {mkdtemp,rm,realpath} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,dirname,resolve,basename} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
assert.equal(process.argv.length,2);
const root=await mkdtemp(join(tmpdir(),'solseal-customers-test-'));
const assertOwned=async()=>{assert.equal(dirname(await realpath(root)),await realpath(tmpdir()));assert.ok(basename(root).startsWith('solseal-customers-test-'));assert.notEqual(resolve(root),resolve(tmpdir()));};await assertOwned();
const port=await new Promise((done,reject)=>{const server=createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const p=server.address().port;server.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'pgdata'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const query=async(sql,args=[])=>{const c=cluster.getPgClient('postgres','127.0.0.1');try{await c.connect();return await c.query(sql,args);}finally{await c.end();}};
const id=n=>`fafd0000-0000-4000-8000-${String(n).padStart(12,'0')}`,owner=id(1),seller=id(2),tenant=id(10);let checks=0;
const details={name:'Fictional concurrent customer',email:'concurrent@example.invalid',phone:'+12025550101',address:null};
const save=async(actor,request,info=details,name='customer-race')=>{const c=cluster.getPgClient('postgres','127.0.0.1');try{await c.connect();await c.query("select set_config('application_name',$1,false)",[name]);await c.query('set role authenticated');await c.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor,role:'authenticated'})]);return(await c.query('select public.save_fulfillment_sale_customer($1,$2,$3) value',[tenant,info,request])).rows[0].value;}finally{await c.end();}};
async function waiting(name){for(let n=0;n<200;n++){if(Number((await query("select count(*) from pg_stat_activity where application_name=$1 and wait_event_type='Lock'",[name])).rows[0].count)===1)return;await delay(25);}throw Error('Expected customer-save lock barrier was not reached.');}
try{
 await cluster.initialise();await cluster.start();await query(readFileSync(new URL('./auth-shim.sql',import.meta.url),'utf8'));await query('create schema extensions;create extension pgcrypto with schema extensions');
 for(const f of ['../migrations/20261015002504_standalone_fulfillment_extraction.sql','../proposed-customer-directory.sql'])await query(readFileSync(new URL(f,import.meta.url),'utf8'));
 await query('insert into auth.users(id,email,email_confirmed_at) values($1,$3,now()),($2,$4,now())',[owner,seller,'owner@example.invalid','seller@example.invalid']);
 await query("insert into public.tenants(id,name,slug,support_email) values($1,'Fictional company','fictional-customers','desk@example.invalid')",[tenant]);
 await query('insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by) values($1,$2)',[tenant,owner]);
 await query("insert into public.fulfillment_client_members(client_tenant_id,user_id,role,created_by) values($1,$2,'client_owner',$2),($1,$3,'pos_employee',$2)",[tenant,owner,seller]);
 const concurrent=await Promise.all([save(owner,id(20)),save(seller,id(21))]);assert.equal(concurrent[0].customer.customer_id,concurrent[1].customer.customer_id);checks++;
 assert.equal(Number((await query('select count(*) from public.customers')).rows[0].count),1);checks++;
 const replay=await Promise.all([save(owner,id(22)),save(owner,id(22))]);assert.deepEqual(replay[0],replay[1]);checks++;
 assert.equal(Number((await query('select count(*) from public.fulfillment_access_audit where action=$1',['sale_customer_saved'])).rows[0].count),3);checks++;
 const changed=await Promise.allSettled([save(owner,id(23)),save(owner,id(23),{...details,name:'Conflicting original'})]);assert.equal(changed.filter(x=>x.status==='fulfilled').length,1);assert.equal(changed.find(x=>x.status==='rejected').reason.code,'23505');checks+=2;
 const lock=cluster.getPgClient('postgres','127.0.0.1');await lock.connect();
 try{await lock.query('begin');await lock.query("update public.fulfillment_client_members set status='disabled' where user_id=$1",[seller]);const completion=Promise.allSettled([save(seller,id(24),{...details,email:'must-not-save@example.invalid',phone:'+12025550109'},'customer-permission-race')]);await waiting('customer-permission-race');await lock.query('commit');const [result]=await completion;assert.equal(result.status,'rejected');assert.equal(result.reason.code,'42501');checks+=2;}finally{await lock.end();}
 assert.equal(Number((await query('select count(*) from public.customers')).rows[0].count),1);checks++;
 assert.equal(Number((await query("select count(*) from app_private.fulfillment_customer_identifiers where value='must-not-save@example.invalid'")).rows[0].count),0);checks++;
 for(const table of ['payment_transactions','fulfillment_stock_ledger','orders','tenant_members']){
  const name=table.includes('.')?table:`public.${table}`;assert.equal(Number((await query(`select count(*) from ${name}`)).rows[0].count),0);checks++;
 }
 assert.equal(Number((await query('select count(*) from auth.users')).rows[0].count),2);checks++;
 console.log(`Customer concurrency: ${checks} native PostgreSQL checks passed. No hosted service, stock, payment or access provisioning.`);
}finally{await cluster.stop().catch(()=>{});await assertOwned();await rm(root,{recursive:true,force:true});}
