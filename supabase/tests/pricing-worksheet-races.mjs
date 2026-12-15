// Real disposable loopback PostgreSQL. No hosted target/credential can be passed.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {randomBytes} from 'node:crypto';
import {mkdtemp,rm,lstat} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,dirname,resolve,basename} from 'node:path';
assert.equal(process.argv.length,2,'No supplied target, URL or credential is accepted.');
const root=await mkdtemp(join(tmpdir(),'solseal-pricing-test-'));
assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-pricing-test-'));
const port=await new Promise((done,reject)=>{const server=createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const p=server.address().port;server.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'pgdata'),user:'postgres',password:randomBytes(32).toString('hex'),port,
 authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],
 postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const id=n=>`fac91000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [owner,manager,provider,row]=[1,2,3,4].map(id);
const query=async(sql,args=[])=>{const c=cluster.getPgClient('postgres','127.0.0.1');try{await c.connect();return await c.query(sql,args);}finally{await c.end();}};
const actor=async(sql,args=[])=>{const c=cluster.getPgClient('postgres','127.0.0.1');try{await c.connect();await c.query('set role authenticated');
 await c.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:manager,role:'authenticated'})]);return await c.query(sql,args);}finally{await c.end();}};
const patch={source_code:'FICTIONAL',name:'Fictional source',specification:'Fictional ten units',actual_cost_cents:1234,source_pack_count:10};
const save=(request,version=1,cost=1234)=>actor('select public.save_fulfillment_pricing_cost($1,$2,$3,$4,$5) value',[owner,row,version,JSON.stringify({...patch,actual_cost_cents:cost}),request]);
let checks=0;
const check=(x,msg)=>{assert.ok(x,msg);checks++;};
try{
 await cluster.initialise();await cluster.start();
 await query(readFileSync(new URL('./auth-shim.sql',import.meta.url),'utf8'));await query('create extension pgcrypto');
 await query(readFileSync(new URL('../migrations/20261015002504_standalone_fulfillment_extraction.sql',import.meta.url),'utf8'));
 await query(readFileSync(new URL('../proposed-pricing-worksheet.sql',import.meta.url),'utf8'));
 await query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[manager,'manager@example.test']);
 await query("insert into public.tenants(id,name,slug,support_email) values($1,'Fictional supplier','pricing-race','desk@example.test')",[owner]);
 await query("insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status) values($1,$2,'external','active')",[provider,owner]);
 await query("insert into public.fulfillment_provider_services(provider_id,service_key,status) values($1,'fulfillment','enabled')",[provider]);
 await query("insert into public.fulfillment_provider_members(provider_id,user_id,role,created_by) values($1,$2,'provider_manager',$2)",[provider,manager]);
 await query("insert into app_private.fulfillment_pricing_workbooks(owner_tenant_id,approved_wholesale,approved_source_sha256,cost_source_sha256,approval_reference,approved_by) values($1,'[]',$2,$2,'Fictional approval',$3)",[owner,'a'.repeat(64),manager]);
 await query('insert into app_private.fulfillment_pricing_cost_rows(id,owner_tenant_id,source_code,name,specification,actual_cost_cents,source_pack_count) values($1,$2,$3,$4,$5,1000,10)',[row,owner,patch.source_code,patch.name,patch.specification]);
 const pair=await Promise.all([save(id(20)),save(id(20))]);
 check(pair.every(x=>x.rows[0].value.row.version===2),'same request updates cost once');
 check(pair.filter(x=>x.rows[0].value.replayed).length===1,'the second session receives a replay');
 check(Number((await query('select count(*) as n from app_private.fulfillment_pricing_cost_events')).rows[0].n)===1,'one immutable event after the race');
 const competing=await Promise.allSettled([save(id(21),2,1300),save(id(22),2,1400)]);
 check(competing.filter(x=>x.status==='fulfilled').length===1,'one reviewer wins a shared version');
 check(competing.find(x=>x.status==='rejected').reason.code==='40001','competing stale/busy save fails closed');
 check((await query('select version from app_private.fulfillment_pricing_cost_rows where id=$1',[row])).rows[0].version===3,'no hidden overwrite');
 const holder=cluster.getPgClient('postgres','127.0.0.1');await holder.connect();
 try{
  await holder.query('begin');await holder.query("update public.fulfillment_provider_members set status='disabled' where provider_id=$1 and user_id=$2",[provider,manager]);
  await assert.rejects(()=>save(id(23),3),e=>e.code==='40001');checks++;
  await holder.query('commit');
 }finally{await holder.query('rollback').catch(()=>{});await holder.end();}
 await assert.rejects(()=>save(id(24),3),e=>e.code==='42501');checks++;
 await query("update public.fulfillment_provider_members set status='active' where provider_id=$1 and user_id=$2",[provider,manager]);
 // Drop the original response and recover through the read-only receipt API.
 await save(id(25),3,1500);
 const recovered=(await actor('select public.read_fulfillment_pricing_cost_receipt($1,$2) value',[owner,id(25)])).rows[0].value;
 check(recovered.row.version===4&&recovered.row.actual_cost_cents===1500,'lost response recovers the original cost');
 check((await save(id(25),3,1500)).rows[0].value.row.version===4,'recovery cannot edit a second time');
 check(Number((await query('select count(*) as n from app_private.fulfillment_pricing_cost_events')).rows[0].n)===3,'three edits, three events');
 for(const table of ['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number((await query('select count(*) as n from public.'+table)).rows[0].n)===0,'no real transactions in '+table);
 console.log(JSON.stringify({status:'passed',checks,hosted:false,native:true}));
}catch(error){console.error(JSON.stringify({status:'failed',checks,code:error.code,message:error.message}));process.exitCode=1;}
finally{
 await cluster.stop().catch(()=>{});
 assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-pricing-test-'));
 assert.equal((await lstat(root)).isSymbolicLink(),false);
 await rm(root,{recursive:true,force:true});
}
