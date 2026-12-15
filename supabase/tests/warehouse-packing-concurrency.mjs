// Disposable loopback PostgreSQL only; no hosted target or connection argument.
import assert from 'node:assert/strict';
import {mkdtemp,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import EmbeddedPostgres from 'embedded-postgres';
import {seedWarehousePackingFixture} from './helpers/warehouse-packing-fixture.mjs';
import {id} from './helpers/pos-processor-fixture.mjs';
if(process.argv.length!==2)throw Error('This runner accepts no connection or target arguments.');
const root=await mkdtemp(join(tmpdir(),'solseal-warehouse-packing-'));assert.equal(dirname(root),resolve(tmpdir()));
const port=await new Promise((done,reject)=>{const server=createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(()=>done(port));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0,sequence=60000;
const connect=async()=>{const client=cluster.getPgClient('postgres','127.0.0.1');await client.connect();clients.push(client);return client;};
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 await cluster.initialise();await cluster.start();const admin=await connect(),seed=await connect(),a=await connect(),b=await connect(),holder=await connect();
 const f=await seedWarehousePackingFixture({exec:sql=>seed.query(sql),query:(sql,args)=>seed.query(sql,args)});const tx=await f.settle();
 const value=async(sql,args=[])=>(await admin.query(sql,args)).rows[0].value;
 const actor=async c=>{await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.owner,role:'authenticated'})]);};
 const result=p=>p.then(r=>({ok:true,value:r.rows[0].value}),e=>({ok:false,code:e.code,message:e.message}));
 await Promise.all([a,b].map(actor));
 const request=id(sequence++),prepare=c=>result(c.query('select public.prepare_warehouse_booking_packing($1,$2,$3,$4) value',[f.tenant,f.order,f.relation,request]));
 const attempts=await Promise.all([a,b].map(prepare));assert.ok(attempts.some(r=>r.ok));checks++;for(const r of attempts.filter(r=>!r.ok))eq(r.code,'40001');
 const ready=attempts.find(r=>r.ok).value;eq((await prepare(a)).value.linked_order_id,ready.linked_order_id);eq(Number(await value('select count(*) value from app_private.warehouse_packing_handoffs')),1);
 const snapshot=c=>result(c.query('select public.read_fulfillment_packing_verification($1,$2,$3,$4) value',[f.tenant,f.provider,f.near,f.order]));
 const wait=async name=>{for(let n=0;n<200;n++){if((await admin.query("select 1 from pg_stat_activity where application_name=$1 and wait_event_type='Lock'",[name])).rows.length){checks++;return;}await delay(20);}throw Error('Expected packing authority/financial lock wait was not observed.');};
 // An uncommitted refund blocks a fresh packing snapshot, then remains a payment hold.
 await holder.query('begin');await holder.query('update public.payment_transactions set refunded_amount_cents=100 where id=$1',[tx]);eq((await snapshot(a)).code,'40001');await holder.query('commit');eq((await snapshot(a)).message,'warehouse_packing_verified_payment_required');await admin.query('update public.payment_transactions set refunded_amount_cents=0 where id=$1',[tx]);
 // Role revocation cannot race a new packing save.
 await holder.query('begin');await holder.query("update public.fulfillment_provider_members set status='disabled' where id=$1",[f.member]);eq((await snapshot(a)).code,'40001');await holder.query('commit');eq((await snapshot(a)).code,'42501');await admin.query("update public.fulfillment_provider_members set status='active' where id=$1",[f.member]);
 // A verified scan's authority locks delay revocation until its transaction finishes.
 await a.query('begin');eq((await snapshot(a)).ok,true);await holder.query("set application_name='packing-assignment-revocation'");
 const revocation=holder.query("update public.fulfillment_location_assignments set status='disabled' where provider_membership_id=$1",[f.member]);await wait('packing-assignment-revocation');await a.query('rollback');await revocation;eq((await snapshot(a)).code,'42501');await admin.query("update public.fulfillment_location_assignments set status='active' where provider_membership_id=$1",[f.member]);
 // The same source locks fence a late refund until the scan transaction ends.
 await a.query('begin');eq((await snapshot(a)).ok,true);await holder.query("set application_name='packing-refund-after-review'");
 const refund=holder.query('update public.payment_transactions set refunded_amount_cents=100 where id=$1',[tx]);await wait('packing-refund-after-review');await a.query('rollback');await refund;eq((await snapshot(a)).message,'warehouse_packing_verified_payment_required');await admin.query('update public.payment_transactions set refunded_amount_cents=0 where id=$1',[tx]);
 const data=async()=>{const s=(await snapshot(a)).value;return value('select app_private.packing_scan_input($1,$2) value',[JSON.stringify(s),JSON.stringify(s.lines[0])]);};
 const register=(c,input,key)=>c.query('select public.register_fulfillment_packing_intent($1,$2,$3,$4,$5,$6) value',[f.tenant,f.provider,f.near,f.order,JSON.stringify(input),key]);
 const scan=(c,input,key)=>result(c.query('select public.confirm_fulfillment_packing_scan($1,$2,$3,$4,$5,$6) value',[f.tenant,f.provider,f.near,f.order,JSON.stringify(input),key]));
 const input=await data(),key=id(sequence++);await register(a,input,key);const scans=await Promise.all([a,b].map(c=>scan(c,input,key)));assert.ok(scans.some(r=>r.ok));checks++;
 for(const r of scans.filter(r=>!r.ok))eq(r.code,'40001');const packed=scans.find(r=>r.ok).value;eq((await scan(a,input,key)).value.packing_event_id,packed.packing_event_id);
 eq(Number(await value('select count(*) value from app_private.fulfillment_packing_events where order_id=$1',[f.order])),1);
 const staleInput=await data(),keys=[id(sequence++),id(sequence++)];await register(a,staleInput,keys[0]);await register(b,staleInput,keys[1]);const competing=await Promise.all([a,b].map((c,n)=>scan(c,staleInput,keys[n])));eq(competing.filter(r=>r.ok).length,1);for(const r of competing.filter(r=>!r.ok))eq(r.code,'40001');
 eq(Number(await value('select count(*) value from app_private.fulfillment_packing_events where order_id=$1',[f.order])),2);eq((await snapshot(a)).value.lines[0].remaining_packages,1);
 eq(await value('select quantity_available value from public.batches where id=$1',[f.received.batch_id]),0);eq(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.received.batch_id]),0);eq(Number(await value("select count(*) value from public.fulfillment_stock_ledger where source_type='warehouse_booking' and source_id=$1",[f.held.booking_id])),1);
 eq(Number(await value('select count(*) value from public.shipments where order_id=$1',[f.order])),0);
 console.log(`Warehouse packing concurrency: ${checks} native PostgreSQL checks passed. Concurrent packing, refund and role changes preserve one stock debit and exact scan counts.`);
}catch(error){console.error(JSON.stringify({message:error.message,code:error.code,where:error.where,stack:error.code?undefined:error.stack},null,2));process.exitCode=1;}finally{
 await Promise.allSettled(clients.map(c=>c.end()));await cluster.stop().catch(()=>{});
 assert.equal(dirname(await realpath(root)),await realpath(tmpdir()));assert.ok(root.startsWith(join(tmpdir(),'solseal-warehouse-packing-')));await rm(root,{recursive:true,force:true});
}
