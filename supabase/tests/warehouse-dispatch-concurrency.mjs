// New disposable PostgreSQL on loopback. No hosted connection or target argument.
import assert from 'node:assert/strict';
import {mkdtemp,rm,realpath,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import EmbeddedPostgres from 'embedded-postgres';
import {seedWarehousePackingFixture} from './helpers/warehouse-packing-fixture.mjs';
import {id} from './helpers/pos-processor-fixture.mjs';
if(process.argv.length!==2)throw Error('This runner accepts no hosted connection or target.');
const root=await mkdtemp(join(tmpdir(),'solseal-warehouse-dispatch-'));assert.equal(dirname(root),resolve(tmpdir()));
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>done(port));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0,sequence=80000;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 await cluster.initialise();await cluster.start();const admin=await connect(),seed=await connect(),a=await connect(),b=await connect(),holder=await connect();
 const f=await seedWarehousePackingFixture({exec:sql=>seed.query(sql),query:(sql,args)=>seed.query(sql,args)}),tx=await f.settle();
 await admin.query(await readFile(new URL('../proposed-warehouse-dispatch.sql',import.meta.url),'utf8'));
 const actor=async c=>{await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.owner,role:'authenticated'})]);};
 const value=async(sql,args=[])=>(await admin.query(sql,args)).rows[0].value,result=p=>p.then(r=>({ok:true,value:r.rows[0].value}),e=>({ok:false,code:e.code,message:e.message}));
 await actor(a);await actor(b);
 await a.query('select public.prepare_warehouse_booking_packing($1,$2,$3,$4)',[f.tenant,f.order,f.relation,id(sequence++)]);
 for(let n=0;n<3;n++){
  const s=(await a.query('select public.read_fulfillment_packing_verification($1,$2,$3,$4) value',[f.tenant,f.provider,f.near,f.order])).rows[0].value;
  const input=await value('select app_private.packing_scan_input($1,$2) value',[JSON.stringify(s),JSON.stringify(s.lines[0])]),key=id(sequence++);
  await a.query('select public.register_fulfillment_packing_intent($1,$2,$3,$4,$5,$6)',[f.tenant,f.provider,f.near,f.order,JSON.stringify(input),key]);
  await a.query('select public.confirm_fulfillment_packing_scan($1,$2,$3,$4,$5,$6)',[f.tenant,f.provider,f.near,f.order,JSON.stringify(input),key]);
 }
 const read=c=>result(c.query('select public.read_warehouse_booking_dispatch($1,$2) value',[f.tenant,f.order]));
 const review=(await read(a)).value.review,request=id(sequence++);
 const dispatch=(c,key=request)=>result(c.query("select public.dispatch_warehouse_booking($1,$2,$3,'Synthetic Carrier','SYNTHETIC-NATIVE-001',true,$4) value",[f.tenant,f.order,JSON.stringify(review),key]));
 await holder.query('begin');await holder.query('update public.payment_transactions set refunded_amount_cents=100 where id=$1',[tx]);eq((await dispatch(a)).code,'40001');await holder.query('commit');eq((await dispatch(a)).message,'warehouse_packing_verified_payment_required');await admin.query('update public.payment_transactions set refunded_amount_cents=0 where id=$1',[tx]);
 await holder.query('begin');await holder.query("update public.fulfillment_location_assignments set status='disabled' where provider_membership_id=$1",[f.member]);eq((await dispatch(a)).code,'40001');await holder.query('commit');eq((await dispatch(a)).code,'42501');await admin.query("update public.fulfillment_location_assignments set status='active' where provider_membership_id=$1",[f.member]);
 const attempts=await Promise.all([dispatch(a,request),dispatch(b,id(sequence++))]);eq(attempts.filter(r=>r.ok).length,1);for(const r of attempts.filter(r=>!r.ok))eq(r.code,'40001');
 const sent=attempts.find(r=>r.ok).value;const original=sent.request_id;eq((await dispatch(a,original)).value.shipment_id,sent.shipment_id);eq((await read(a)).value.shipment.shipment_id,sent.shipment_id);
 eq(Number(await value('select count(*) value from public.shipments where order_id=$1',[f.order])),1);eq(Number(await value('select count(*) value from app_private.warehouse_dispatches where booking_id=$1',[f.held.booking_id])),1);
 eq(await value('select quantity_available value from public.batches where id=$1',[f.received.batch_id]),0);eq(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.received.batch_id]),0);eq(Number(await value("select count(*) value from public.fulfillment_stock_ledger where source_type='warehouse_booking' and source_id=$1",[f.held.booking_id])),1);
 eq(Number(await value('select count(*) value from app_private.fulfillment_packing_events where order_id=$1',[f.order])),3);eq(await value('select status value from public.orders where id=$1',[f.order]),'shipped');
 console.log(`Warehouse dispatch concurrency: ${checks} native PostgreSQL checks passed. Competing dispatch, refunds and role changes create one shipment and no additional inventory debit.`);
}catch(error){console.error(JSON.stringify({message:error.message,code:error.code,where:error.where,stack:error.code?undefined:error.stack},null,2));process.exitCode=1;}finally{
 await Promise.allSettled(clients.map(c=>c.end()));await cluster.stop().catch(()=>{});
 assert.equal(dirname(await realpath(root)),await realpath(tmpdir()));assert.ok(root.startsWith(join(tmpdir(),'solseal-warehouse-dispatch-')));await rm(root,{recursive:true,force:true});
}
