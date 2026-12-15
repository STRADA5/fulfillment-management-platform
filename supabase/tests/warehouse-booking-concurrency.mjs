// Disposable native PostgreSQL only. No target, credential or connection arguments.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import EmbeddedPostgres from 'embedded-postgres';
import {seedWarehouseFixture} from './helpers/warehouse-fixture.mjs';
import {id} from './helpers/pos-processor-fixture.mjs';
if(process.argv.length!==2)throw Error('This runner accepts no connection or target arguments.');
const root=await mkdtemp(join(tmpdir(),'solseal-warehouse-booking-'));assert.equal(dirname(root),resolve(tmpdir()));
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0,sequence=30000;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 await cluster.initialise();await cluster.start();const admin=await connect(),seed=await connect(),holder=await connect(),a=await connect(),b=await connect();
 const f=await seedWarehouseFixture({exec:s=>seed.query(s),query:(s,p)=>seed.query(s,p)},{booking:true});
 const value=async(sql,args=[])=>(await admin.query(sql,args)).rows[0].value;
 const actor=async c=>{await c.query('reset role');await c.query('set role authenticated');await c.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.owner,role:'authenticated'})]);};
 const preview=async(order=f.order)=>(await seed.query('select public.preview_fulfillment_warehouse_booking($1,$2,$3) value',[f.tenant,order,f.near])).rows[0].value;
 const reserve=(c,review,request)=>c.query('select public.reserve_fulfillment_warehouse_booking($1,$2,$3,$4,$5) value',[f.tenant,review.order_id,review.location_id,JSON.stringify(review),request]).then(r=>({ok:true,value:r.rows[0].value}),e=>({ok:false,code:e.code,message:e.message}));
 const cancel=(c,booking,request)=>c.query("select public.cancel_unpaid_warehouse_booking($1,$2,$3,1,'Synthetic unpaid cancellation',$4) value",[f.tenant,booking.booking_id,booking.order_id,request]).then(r=>({ok:true,value:r.rows[0].value}),e=>({ok:false,code:e.code,message:e.message}));
 const fresh=async(quantity=1)=>{const order=id(sequence++),item=id(sequence++);await admin.query("insert into public.orders(id,tenant_id,order_number,status,payment_status,subtotal_cents,total_cents,shipping_address) values($1,$2,$3,'awaiting_payment','pending',$4,$4,'{\"postal_code\":\"30046\",\"country\":\"US\"}')",[order,f.tenant,'NATIVE-'+sequence,quantity*1000]);await admin.query("insert into public.order_items(id,tenant_id,order_id,product_id,variant_id,product_name,quantity,unit_price_cents,total_cents) values($1,$2,$3,$4,$5,'Synthetic item',$6,1000,$7)",[item,f.tenant,order,f.product,f.variant,quantity,quantity*1000]);return order;};
 const wait=async name=>{for(let n=0;n<200;n++){if((await admin.query("select 1 from pg_stat_activity where application_name=$1 and wait_event_type='Lock'",[name])).rows.length){checks++;return;}await delay(20);}throw Error('Expected native foreign-key lock wait was not observed.');};
 await Promise.all([seed,a,b].map(actor));
 const initial=await preview(),request=id(sequence++);const attempts=await Promise.all([a,b].map(c=>reserve(c,initial,request)));
 assert.ok(attempts.some(r=>r.ok));checks++;for(const result of attempts.filter(r=>!r.ok))eq(result.code,'40001');
 const booked=attempts.find(r=>r.ok).value;eq((await reserve(a,initial,request)).value.booking_id,booked.booking_id);
 eq(Number(await value('select count(*) value from app_private.warehouse_bookings')),1);eq(await value('select quantity_available value from public.batches where id=$1',[f.nearBatch]),2);
 const orders=await Promise.all([fresh(2),fresh(2)]),reviews=await Promise.all(orders.map(preview));
 const competing=await Promise.all([a,b].map((c,n)=>reserve(c,reviews[n],id(sequence++))));eq(competing.filter(r=>r.ok).length,1);
 for(const result of competing.filter(r=>!r.ok))assert.ok((result.code==='40001'&&result.message==='warehouse_booking_busy')||(result.code==='23514'&&result.message==='warehouse_booking_stock_unavailable'));checks++;
 eq(await value('select quantity_available value from public.batches where id=$1',[f.nearBatch]),0);eq(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.nearBatch]),0);
 eq((await cancel(a,competing.find(r=>r.ok).value,id(sequence++))).ok,true);
 const cancelRequest=id(sequence++),cancellations=await Promise.all([a,b].map(c=>cancel(c,booked,cancelRequest)));assert.ok(cancellations.some(r=>r.ok));checks++;
 for(const result of cancellations.filter(r=>!r.ok))eq(result.code,'40001');eq((await cancel(a,booked,cancelRequest)).value.stock_reserved,false);
 eq(await value('select quantity_available value from public.batches where id=$1',[f.nearBatch]),5);eq(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.nearBatch]),5);eq(Number(await value("select count(*) value from public.fulfillment_stock_ledger where source_type='warehouse_booking'")),4);
 const revokedOrder=await fresh(),revokedReview=await preview(revokedOrder);await holder.query('begin');await holder.query("update public.fulfillment_client_members set status='disabled' where client_tenant_id=$1 and user_id=$2",[f.tenant,f.owner]);
 const busy=await reserve(a,revokedReview,id(sequence++));eq(busy.code,'40001');await holder.query('commit');eq((await reserve(a,revokedReview,id(sequence++))).code,'42501');await admin.query("update public.fulfillment_client_members set status='active' where client_tenant_id=$1 and user_id=$2",[f.tenant,f.owner]);eq(Number(await value('select count(*) value from app_private.warehouse_bookings')),2);
 // Payment insertion takes the order FK lock first: cancellation must retry.
 const payingOrder=await fresh(),paying=(await reserve(a,await preview(payingOrder),id(sequence++))).value;await holder.query('begin');await holder.query("insert into public.payment_transactions(tenant_id,order_id,provider_id,provider_type,status,amount_cents) values($1,$2,$3,'stripe_connect','pending',1000)",[f.tenant,payingOrder,f.stripe]);eq((await cancel(a,paying,id(sequence++))).code,'40001');await holder.query('commit');const paymentBlocked=await cancel(a,paying,id(sequence++));eq(paymentBlocked.message,'warehouse_booking_payment_or_dispatch_review_required');
 // Cancellation wins first: the waiting late payment fails at deferred commit.
 const cancelledOrder=await fresh(),cancelling=(await reserve(a,await preview(cancelledOrder),id(sequence++))).value;await actor(holder);await holder.query('begin');const releasingKey=id(sequence++);eq((await cancel(holder,cancelling,releasingKey)).ok,true);
 const busyRecovery=await a.query('select public.read_warehouse_booking_request($1,$2,$3) value',[f.tenant,cancelledOrder,releasingKey]).then(()=>({ok:true}),e=>({ok:false,code:e.code}));eq(busyRecovery.code,'40001');
 const payClient=await connect();await payClient.query("set application_name='warehouse-late-payment'");const late=payClient.query("insert into public.payment_transactions(tenant_id,order_id,provider_id,provider_type,status,amount_cents) values($1,$2,$3,'stripe_connect','pending',1000)",[f.tenant,cancelledOrder,f.stripe]).then(()=>({ok:true}),e=>({ok:false,code:e.code,message:e.message}));await wait('warehouse-late-payment');await holder.query('commit');eq((await late).message,'warehouse_booking_payment_reconciliation_required');
 eq(Number(await value('select count(*) value from public.payment_transactions where order_id=$1',[cancelledOrder])),0);eq(await value('select quantity_available value from public.batches where id=$1',[f.nearBatch]),4);eq(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.nearBatch]),4);eq(Number(await value('select count(*) value from public.payment_providers')),3);
 eq((await a.query('select public.read_warehouse_booking_request($1,$2,$3) value',[f.tenant,cancelledOrder,releasingKey])).rows[0].value.booking.status,'released');
 const recoveringOrder=await fresh(),recoveringReview=await preview(recoveringOrder),recoveringKey=id(sequence++);await holder.query('begin');const inFlight=await reserve(holder,recoveringReview,recoveringKey);eq(inFlight.ok,true);
 const inflightRead=await a.query('select public.read_warehouse_booking_request($1,$2,$3) value',[f.tenant,recoveringOrder,recoveringKey]).then(()=>({ok:true}),e=>({ok:false,code:e.code}));eq(inflightRead.code,'40001');await holder.query('commit');
 eq((await a.query('select public.read_warehouse_booking_request($1,$2,$3) value',[f.tenant,recoveringOrder,recoveringKey])).rows[0].value.booking.booking_id,inFlight.value.booking_id);eq(await value('select quantity_available value from public.batches where id=$1',[f.nearBatch]),3);eq(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.nearBatch]),3);
 console.log(`Warehouse booking concurrency: ${checks} native PostgreSQL assertions passed.`);
}finally{
 await Promise.allSettled(clients.map(c=>c.end()));await cluster.stop().catch(()=>{});
 assert.equal(dirname(root),resolve(tmpdir()));assert.ok(root.startsWith(join(tmpdir(),'solseal-warehouse-booking-')));await rm(root,{recursive:true,force:true});
}
