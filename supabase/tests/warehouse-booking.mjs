import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {seedWarehouseFixture} from './helpers/warehouse-fixture.mjs';
import {id} from './helpers/pos-processor-fixture.mjs';
const db=new PGlite({extensions:{pgcrypto}});let checks=0,sequence=20000;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
const denied=async(fn,code,message)=>{await assert.rejects(fn,e=>e.code===code&&(!message||e.message===message));checks++;};
const value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value;
const root=()=>db.exec('reset role');
const actor=async user=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:'authenticated'})]);};
try{
 const f=await seedWarehouseFixture(db,{booking:true});
 eq(await value("select to_regprocedure('public.digest(bytea,text)') is null value"),true);
 eq(await value("select encode(pg_catalog.sha256(convert_to('warehouse-review','UTF8')),'hex')=encode(extensions.digest(convert_to('warehouse-review','UTF8'),'sha256'),'hex') value"),true);
 const fingerprint=await value('select app_private.warehouse_order_fingerprint($1,$2) value',[f.tenant,f.order]);
 eq(/^[0-9a-f]{64}$/.test(fingerprint),true);
 const preview=(order=f.order,location=f.near)=>value('select public.preview_fulfillment_warehouse_booking($1,$2,$3) value',[f.tenant,order,location]);
 const reserve=(review,request=id(sequence++))=>value('select public.reserve_fulfillment_warehouse_booking($1,$2,$3,$4,$5) value',[f.tenant,review.order_id,review.location_id,JSON.stringify(review),request]);
 const fresh=async(quantity=1)=>{await root();const order=id(sequence++),item=id(sequence++);await db.query("insert into public.orders(id,tenant_id,order_number,status,payment_status,subtotal_cents,total_cents,shipping_address) values($1,$2,$3,'awaiting_payment','pending',$4,$4,$5)",[order,f.tenant,'BOOKING-'+sequence,1000*quantity,JSON.stringify({postal_code:'30046',country:'US'})]);await db.query("insert into public.order_items(id,tenant_id,order_id,product_id,variant_id,product_name,quantity,unit_price_cents,total_cents) values($1,$2,$3,$4,$5,'Synthetic item',$6,1000,$7)",[item,f.tenant,order,f.product,f.variant,quantity,1000*quantity]);await actor(f.owner);return{order,item};};
 await actor(f.owner);const review=await preview();eq(review.reserved,false);eq(review.allocations.length,1);eq(review.allocations[0].stock.batch_id,f.nearBatch);eq(review.allocations[0].quantity,3);
 const request=id(sequence++),booked=await reserve(review,request);eq(booked.stock_reserved,true);eq(booked.ready_for_packing,false);eq((await reserve(review,request)).booking_id,booked.booking_id);
 await denied(()=>reserve({...review,warehouse_name:'Changed name'}),'23514');
 await root();eq(await value('select quantity_available value from public.batches where id=$1',[f.nearBatch]),2);eq(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.nearBatch]),2);eq(Number(await value("select count(*) value from public.fulfillment_stock_ledger where source_type='warehouse_booking'")),1);eq(Number(await value('select count(*) value from app_private.warehouse_bookings')),1);eq(Number(await value('select count(*) value from public.payment_transactions')),0);eq(await value('select payment_status value from public.orders where id=$1',[f.order]),'pending');
 // An item edit that does not touch order.updated_at must still invalidate review.
 const changed=await fresh(),before=await preview(changed.order,f.far);await root();await db.query('update public.order_items set quantity=2,total_cents=2000 where id=$1',[changed.item]);await actor(f.owner);await denied(()=>reserve(before),'40001');
 const address=await fresh(),addressReview=await preview(address.order,f.far);await root();await db.query("update public.orders set shipping_address=shipping_address||'{\"postal_code\":\"32401\"}' where id=$1",[address.order]);await actor(f.owner);await denied(()=>reserve(addressReview),'40001');
 const foreign=await fresh(),foreignReview=await preview(foreign.order,f.far);await actor(f.outsider);await denied(()=>reserve(foreignReview),'42501');await actor(f.owner);
 await root();eq(Number(await value('select count(*) value from app_private.warehouse_bookings')),1);eq(await value("select has_table_privilege('authenticated','app_private.warehouse_bookings','SELECT,INSERT,UPDATE,DELETE') value"),false);eq(await value("select has_function_privilege('service_role','public.reserve_fulfillment_warehouse_booking(uuid,uuid,uuid,jsonb,uuid)','EXECUTE') value"),false);
 const cancel=(booking,request=id(sequence++))=>value("select public.cancel_unpaid_warehouse_booking($1,$2,$3,1,'Customer cancelled before payment',$4) value",[f.tenant,booking.booking_id,booking.order_id,request]);
 await actor(f.owner);const cancelRequest=id(sequence++),released=await cancel(booked,cancelRequest);eq(released.status,'released');eq(released.stock_reserved,false);eq((await cancel(booked,cancelRequest)).booking_id,booked.booking_id);await denied(()=>cancel(booked),'40001');
 const recovered=await reserve(review,request);eq(recovered.status,'released');eq(recovered.stock_reserved,false);eq(recovered.version,2);
 await root();eq(await value('select quantity_available value from public.batches where id=$1',[f.nearBatch]),5);eq(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.nearBatch]),5);eq(await value('select status value from public.orders where id=$1',[f.order]),'cancelled');eq(await value('select status value from public.order_inventory_reservations where order_id=$1',[f.order]),'released');eq(Number(await value('select count(*) value from app_private.warehouse_booking_events')),2);eq(Number(await value("select count(*) value from public.fulfillment_stock_ledger where source_type='warehouse_booking'")),2);
 // Paid or externally uncertain payment attempts cannot be restocked here.
 const paidOrder=await fresh(),paidReview=await preview(paidOrder.order,f.far),paidBooking=await reserve(paidReview);await root();await db.query("update public.orders set status='paid',payment_status='paid' where id=$1",[paidOrder.order]);await actor(f.owner);await denied(()=>cancel(paidBooking),'23514','warehouse_booking_payment_or_dispatch_review_required');
 const pendingOrder=await fresh(),pendingReview=await preview(pendingOrder.order,f.far),pendingBooking=await reserve(pendingReview);await root();await db.query("insert into public.payment_transactions(tenant_id,order_id,provider_id,provider_type,status,amount_cents) values($1,$2,$3,'stripe_connect','pending',1000)",[f.tenant,pendingOrder.order,f.stripe]);await actor(f.owner);await denied(()=>cancel(pendingBooking),'23514','warehouse_booking_payment_or_dispatch_review_required');
 await root();eq(await value('select quantity_available value from public.batches where id=$1',[f.farBatch]),8);eq(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.farBatch]),8);
 // Existing generic writes cannot detach this new stock hold from its audit.
 await denied(()=>db.query('update public.order_items set quantity=99 where id=$1',[paidOrder.item]),'23514','warehouse_booking_order_item_binding_invalid');
 await denied(()=>db.query("update public.order_inventory_reservations set status='released' where order_id=$1",[paidOrder.order]),'23514','warehouse_booking_reservation_binding_invalid');
 await denied(()=>db.query("update public.orders set status='cancelled' where id=$1",[paidOrder.order]),'23514','warehouse_booking_cancellation_required');
 await denied(()=>db.query("update public.orders set status='shipped' where id=$1",[paidOrder.order]),'23514','warehouse_booking_packing_integration_required');
 await denied(()=>db.query("insert into public.shipments(tenant_id,order_id,status) values($1,$2,'pending')",[f.tenant,paidOrder.order]),'23514','warehouse_booking_packing_integration_required');
 await denied(()=>db.query("insert into public.fulfillment_linked_orders(client_tenant_id,provider_id,retail_order_id,stock_source_location_id,fulfillment_method,workflow,status,created_by) values($1,$2,$3,$4,'shipment','client_warehouse','review_required',$5)",[f.tenant,f.provider,paidOrder.order,f.far,f.owner]),'23514','warehouse_booking_packing_integration_required');
 await denied(()=>db.query("delete from app_private.warehouse_booking_events where booking_id=$1",[paidBooking.booking_id]),'42501','fulfillment_immutable_record');
 const heldOrder=await fresh(),heldReview=await preview(heldOrder.order,f.far),heldBooking=await reserve(heldReview);await root();await db.query("update public.batches set status='held' where id=$1",[f.farBatch]);await actor(f.owner);await cancel(heldBooking);await root();eq(await value('select status value from public.batches where id=$1',[f.farBatch]),'held');eq(await value('select quantity_available value from public.batches where id=$1',[f.farBatch]),8);
 // Unrelated orders and existing register stock are unaffected by the gate.
 const unrelated=await fresh();await root();await db.query("update public.orders set status='cancelled' where id=$1",[unrelated.order]);eq(await value('select status value from public.orders where id=$1',[unrelated.order]),'cancelled');eq(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.batch]),20);eq(await value('select is_default value from public.payment_providers where id=$1',[f.stripe]),true);
 await denied(()=>db.query("insert into public.payment_transactions(tenant_id,order_id,provider_id,provider_type,status,amount_cents) values($1,$2,$3,'stripe_connect','pending',3000)",[f.tenant,f.order,f.stripe]),'23514','warehouse_booking_payment_reconciliation_required');
 await denied(()=>db.query("update public.orders set status='paid',payment_status='paid' where id=$1",[f.order]),'23514','warehouse_booking_released_order_closed');
 await actor(f.owner);const recoveredRead=await value('select public.read_warehouse_booking_request($1,$2,$3) value',[f.tenant,f.order,request]);eq(recoveredRead.booking.stock_reserved,false);eq(recoveredRead.booking.booking_id,booked.booking_id);
 eq((await value('select public.read_warehouse_booking_request($1,$2,$3) value',[f.tenant,f.order,cancelRequest])).booking.status,'released');
 eq((await value('select public.read_warehouse_booking_request($1,$2,$3) value',[f.tenant,f.order,id(sequence++)])).booking,null);
 await actor(f.outsider);await denied(()=>value('select public.read_warehouse_booking_request($1,$2,$3) value',[f.tenant,f.order,request]),'42501');
 // Known location debits are not subtracted a second time by later previews.
 const remaining=await fresh(1),remainingReview=await preview(remaining.order,f.near),firstRemaining=await reserve(remainingReview);
 const secondRemaining=await fresh(2),secondRemainingReview=await preview(secondRemaining.order,f.near);eq(secondRemainingReview.allocations[0].stock.available,4);const secondRemainingBooking=await reserve(secondRemainingReview);
 await cancel(secondRemainingBooking);await cancel(firstRemaining);await root();eq(await value('select quantity_available value from public.batches where id=$1',[f.nearBatch]),5);eq(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.nearBatch]),5);
 const priorBookings=Number(await value('select count(*) value from app_private.warehouse_bookings'));await actor(f.owner);
 const legacy=await f.begin(await f.quote(),f.stripe);eq(legacy.provider_id,f.stripe);await root();eq(await value('select quantity_available value from public.batches where id=$1',[f.batch]),19);eq(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.batch]),19);eq(Number(await value('select count(*) value from app_private.warehouse_bookings')),priorBookings);
 await db.query("update auth.users set banned_until=now()+interval '1 day' where id=$1",[f.owner]);await actor(f.owner);
 await denied(()=>value('select public.read_warehouse_booking_request($1,$2,$3) value',[f.tenant,f.order,request]),'42501');await denied(()=>reserve(review,request),'42501');await denied(()=>cancel(booked,cancelRequest),'42501');
 await root();await db.query('update auth.users set banned_until=null,deleted_at=now() where id=$1',[f.owner]);await actor(f.owner);await denied(()=>value('select public.read_warehouse_booking_request($1,$2,$3) value',[f.tenant,f.order,request]),'42501');await root();await db.query('update auth.users set deleted_at=null where id=$1',[f.owner]);
 await db.exec(readFileSync(new URL('assertions.sql',import.meta.url),'utf8'));
 const quality=await db.exec(readFileSync(new URL('repack-output-quality.sql',import.meta.url),'utf8'));
 const qualityChecks=quality.flatMap(r=>r.rows).flatMap(r=>Object.values(r)).filter(v=>typeof v==='string'&&v.startsWith('ok: ')).length;
 assert.equal(qualityChecks,42);
 console.log(`Warehouse booking: ${checks} PostgreSQL assertions passed. Existing repack quality: ${qualityChecks} assertions passed with stock-hold guards installed.`);
}finally{await db.close();}
