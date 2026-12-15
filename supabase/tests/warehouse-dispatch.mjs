import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {seedWarehousePackingFixture} from './helpers/warehouse-packing-fixture.mjs';
import {id} from './helpers/pos-processor-fixture.mjs';
const db=new PGlite({extensions:{pgcrypto}});let checks=0,sequence=70000;
const value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value,root=()=>db.exec('reset role');
const actor=async user=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:'authenticated'})]);};
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;},denied=async(fn,code,message)=>{await assert.rejects(fn,e=>e.code===code&&(!message||e.message===message));checks++;};
try{
 const f=await seedWarehousePackingFixture(db);const tx=await f.settle();await root();await db.exec(readFileSync(new URL('../proposed-warehouse-dispatch.sql',import.meta.url),'utf8'));await actor(f.owner);
 await value('select public.prepare_warehouse_booking_packing($1,$2,$3,$4) value',[f.tenant,f.order,f.relation,id(sequence++)]);
 const read=()=>value('select public.read_warehouse_booking_dispatch($1,$2) value',[f.tenant,f.order]);
 const dispatch=(review,key=id(sequence++),confirmed=true,carrier='Synthetic Carrier',tracking='SYNTHETIC-TRACK-001')=>value('select public.dispatch_warehouse_booking($1,$2,$3,$4,$5,$6,$7) value',[f.tenant,f.order,JSON.stringify(review),carrier,tracking,confirmed,key]);
 await denied(read,'23514','warehouse_dispatch_all_packages_required');await denied(()=>dispatch({},id(sequence++),false),'22023','warehouse_dispatch_input_invalid');
 let earlyReview;
 for(let n=0;n<3;n++){
  const snapshot=await value('select public.read_fulfillment_packing_verification($1,$2,$3,$4) value',[f.tenant,f.provider,f.near,f.order]);if(n===0)earlyReview=snapshot;
  await root();const input=await value('select app_private.packing_scan_input($1,$2) value',[JSON.stringify(snapshot),JSON.stringify(snapshot.lines[0])]);await actor(f.owner);const request=id(sequence++);
  await value('select public.register_fulfillment_packing_intent($1,$2,$3,$4,$5,$6) value',[f.tenant,f.provider,f.near,f.order,JSON.stringify(input),request]);
  await value('select public.confirm_fulfillment_packing_scan($1,$2,$3,$4,$5,$6) value',[f.tenant,f.provider,f.near,f.order,JSON.stringify(input),request]);
 }
 const reviewed=await read();eq(reviewed.state,'review');eq(reviewed.read_only,true);eq(reviewed.review.lines[0].remaining_packages,0);
 await denied(()=>dispatch(earlyReview),'40001','warehouse_dispatch_review_changed');
 await root();await db.query("update public.batches set status='held' where id=$1",[f.received.batch_id]);await actor(f.owner);await denied(()=>dispatch(reviewed.review),'23514');await root();await db.query("update public.batches set status='depleted' where id=$1",[f.received.batch_id]);
 await db.query('update public.payment_transactions set refunded_amount_cents=100 where id=$1',[tx]);await actor(f.owner);await denied(()=>dispatch(reviewed.review),'23514','warehouse_packing_verified_payment_required');await root();await db.query('update public.payment_transactions set refunded_amount_cents=0 where id=$1',[tx]);
 await actor(f.outsider);await denied(()=>dispatch(reviewed.review),'42501');await actor(f.owner);
 const key=id(sequence++),sent=await dispatch(reviewed.review,key);eq(sent.status,'in_transit');eq(sent.inventory_changed,false);eq(sent.label_purchased,false);eq((await dispatch(reviewed.review,key)).shipment_id,sent.shipment_id);
 const history=await read();eq(history.state,'recorded');eq(history.historical,true);eq(history.shipment.shipment_id,sent.shipment_id);
 await denied(()=>dispatch(reviewed.review),'40001','warehouse_dispatch_already_recorded');
 await root();eq(await value('select status value from public.orders where id=$1',[f.order]),'shipped');eq(Number(await value('select count(*) value from public.shipments where order_id=$1',[f.order])),1);eq(Number(await value('select count(*) value from app_private.warehouse_dispatches where booking_id=$1',[f.held.booking_id])),1);
 eq(await value('select quantity_available value from public.batches where id=$1',[f.received.batch_id]),0);eq(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.received.batch_id]),0);eq(Number(await value("select count(*) value from public.fulfillment_stock_ledger where source_type='warehouse_booking' and source_id=$1",[f.held.booking_id])),1);
 await denied(()=>db.query("update public.orders set status='paid' where id=$1",[f.order]),'23514','warehouse_dispatch_order_closed');
 await denied(()=>db.query("update public.shipments set tracking_number='CHANGED' where id=$1",[sent.shipment_id]),'23514','warehouse_booking_packing_integration_required');
 eq(await value("select has_table_privilege('authenticated','app_private.warehouse_dispatches','SELECT,INSERT,UPDATE,DELETE') value"),false);eq(await value("select has_function_privilege('service_role','public.dispatch_warehouse_booking(uuid,uuid,jsonb,text,text,boolean,uuid)','EXECUTE') value"),false);
 await denied(()=>db.query('delete from app_private.warehouse_dispatches where booking_id=$1',[f.held.booking_id]),'42501');
 await db.query("update public.shipments set status='delivered' where id=$1",[sent.shipment_id]);eq(await value('select status value from public.shipments where id=$1',[sent.shipment_id]),'delivered');
 await db.exec('set role service_role');await db.query("select set_config('request.jwt.claim.role','service_role',false),set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");
 await value("select public.process_stripe_financial_event($1,$2,'stripe_direct',$3,$4,$5,'pi_SyntheticWarehouse','ch_SyntheticWarehouse','pi_SyntheticWarehouse',3000,'USD',100,null,null,'evt_AfterDispatchRefund','charge.refunded',now(),repeat('c',64)) value",[f.tenant,f.warehousePaymentProvider,f.warehousePaymentAccount,tx,f.order]);
 await root();eq(await value('select compliance_hold value from public.orders where id=$1',[f.order]),true);eq(await value('select quantity_available value from public.batches where id=$1',[f.received.batch_id]),0);eq(await value('select status value from public.orders where id=$1',[f.order]),'shipped');
 await actor(f.owner);eq((await read()).historical,true);await denied(()=>value("select public.cancel_unpaid_warehouse_booking($1,$2,$3,1,'Cannot cancel dispatched order',$4) value",[f.tenant,f.held.booking_id,f.order,id(sequence++)]),'23514','warehouse_booking_payment_or_dispatch_review_required');
 const pos=await f.begin(await f.quote(),f.stripe);eq(pos.provider_id,f.stripe);await root();eq(await value('select quantity_available value from public.batches where id=$1',[f.batch]),19);
 await db.exec(readFileSync(new URL('assertions.sql',import.meta.url),'utf8'));const quality=await db.exec(readFileSync(new URL('repack-output-quality.sql',import.meta.url),'utf8'));
 const qualityChecks=quality.flatMap(r=>r.rows).flatMap(r=>Object.values(r)).filter(v=>typeof v==='string'&&v.startsWith('ok: ')).length;assert.equal(qualityChecks,42);
 console.log(`Warehouse dispatch: ${checks} PostgreSQL checks passed. Existing repack-quality checks: ${qualityChecks}. Complete registered packing and verified payment are required; one manual shipment creates no extra stock debit or purchased-label claim.`);
}catch(error){console.error(JSON.stringify({message:error.message,code:error.code,where:error.where,query:error.query,stack:error.code?undefined:error.stack},null,2));process.exitCode=1;}finally{await db.close();}
