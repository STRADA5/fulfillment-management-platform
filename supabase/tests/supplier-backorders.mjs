import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

// This receives only the existing disposable native PostgreSQL adapter. No URL,
// credentials, provider requests or hosted test targets are accepted.
export async function runSupplierBackorders(adapter,here,{owner,account,buyer,seller,store,variant}){
 await adapter.exec(await readFile(join(here,'../proposed-client-purchasing.sql'),'utf8'));
 await adapter.exec(await readFile(join(here,'../proposed-supplier-backorders.sql'),'utf8'));
 let checks=0;const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
 const lit=v=>`'${String(v).replaceAll("'","''")}'`,json=v=>lit(JSON.stringify(v))+'::jsonb';
 const identity=id=>`set local role authenticated;set local request.jwt.claim.role='authenticated';set local request.jwt.claims='{"sub":"${id}","role":"authenticated"}';`;
 const service=`reset role;set local request.jwt.claim.role='service_role';set local request.jwt.claims='{"role":"service_role"}';`;
 const merchant=randomUUID(),merchantAccount='acct_BackorderSynthetic',request=randomUUID();
 const providerSeed=`insert into public.payment_providers(id,tenant_id,provider_type,status,display_name,environment,onboarding_status,health_status,external_account_id,config_public,config_secret_ref)
 values('${merchant}','${owner}','stripe_direct','active','Synthetic backorder merchant','live','connected','healthy','${merchantAccount}','{"liveDirectMode":true,"merchantAccountVerified":true,"webhookVerified":true}','synthetic-only');
 insert into app_private.shared_stock_live_payment_accounts(account_id,provider_id) values('${account}','${merchant}');`;
 await adapter.withRolledBackSql('',async query=>{
  const run=async sql=>(await query(sql)).rows[0]?.value;
  const rpc=(op,key=null,payload=null)=>`select public.supplier_backorder_checkout('${account}',${key?lit(key):'null'},'${op}',${json(payload)}) value`;
  const fail=async(sql,code)=>{await query('savepoint rejected');await assert.rejects(query(sql),e=>e.code===code);checks++;await query('rollback to savepoint rejected');};
  await query(identity(buyer));
  const catalog=await run(rpc('list'));assert.ok(catalog.offers.some(o=>o.variant_id===variant&&o.availability==='backordered'));checks++;
  const review=(await run(rpc('review',null,{[variant]:1}))).review;
  eq(review.payment_terms,'full_payment_upfront');eq(review.stock_reserved,false);eq(review.delivery_date,null);assert.ok(review.lines[0].name);checks++;
  eq(catalog.payment_ready,false);
  await fail(rpc('confirm',request,review),'23514');
  await query('reset role');await query(providerSeed);await query(identity(buyer));
  await fail(rpc('confirm',request,{...review,total_cents:1}),'40001');
  const saved=(await run(rpc('confirm',request,review))).document;eq(saved.status,'awaiting_payment');
  eq((await run(rpc('list'))).payment_ready,true);
  const listed=await run(`select public.read_bulk_buyer_portal(null,'${account}') value`);
  eq(listed.orders.find(o=>o.id===saved.order_id).backordered,true);eq(listed.orders.find(o=>o.id===saved.order_id).backorder_request_id,request);
  eq((await run(rpc('confirm',request,review))).document,saved);
  await fail(rpc('confirm',request,{...review,shipping_cents:1}),'23505');
  await query('reset role');eq(Number(await run(`select count(*) value from public.order_inventory_reservations where order_id='${saved.order_id}'`)),0);
  eq(Number(await run(`select count(*) value from public.fulfillment_stock_ledger where source_id='${saved.order_id}'`)),0);
  await query(identity(seller));await fail(rpc('read',request),'42501');await query(identity(buyer));
  const payment=await run(`select public.begin_supplier_backorder_payment('${account}','${request}','${merchant}') value`);
  eq(payment.amount_cents,review.total_cents);eq(await run(`select public.begin_supplier_backorder_payment('${account}','${request}','${merchant}') value`),payment);
  const tx=payment.payment_transaction_id;
  await fail(`select public.attach_supplier_backorder_session('${tx}','${merchant}','cs_live_BackorderSynthetic')`,'42501');
  await query(service);await fail(`select public.attach_supplier_backorder_session('${tx}','${merchant}','cs_test_WrongMode')`,'22023');
  eq(await run(`select public.attach_supplier_backorder_session('${tx}','${merchant}','cs_live_BackorderSynthetic') value`),true);
  const settle=`select reason value from public.process_verified_payment_webhook('stripe_direct','cs_live_BackorderSynthetic','evt_BackorderSynthetic','checkout.session.completed','paid','{}','${owner}','${saved.order_id}','${tx}','${merchant}','${merchantAccount}',${review.total_cents},'USD',repeat('d',64))`;
  eq(await run(settle),'synced');eq(await run(settle),'already-processed');
  await query(identity(buyer));eq((await run(rpc('read',request))).document.status,'paid_awaiting_stock');
  await query('reset role');
  await fail(`insert into shipments(tenant_id,order_id,status) values('${owner}','${saved.order_id}','pending')`,'23514');
  await fail(`update orders set status='processing' where id='${saved.order_id}'`,'23514');
  const item=await run(`select id value from order_items where order_id='${saved.order_id}'`);
  await query(identity(seller));
  const receipt=await run(`select public.receive_fulfillment_product_packages('${owner}',null,'${store}',${json({variant_id:variant,receiving_reference:'BACKORDER-TEST-DELIVERY',supplier_lot_number:'SYNTHETIC-NEW-LOT',package_count:2,manufactured_at:'2025-01-01',expires_at:'2099-01-01',condition_notes:'Synthetic only'})},'${randomUUID()}') value`);
  const selection={[item]:receipt.batch_id},allocationKey=randomUUID();
  const allocate=`select public.allocate_supplier_backorder('${owner}','${saved.order_id}',${json(selection)},'${allocationKey}') value`;
  await fail(allocate,'23514');
  await query('reset role');
  const stamp=await run(`select to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') value from batches where id='${receipt.batch_id}'`);
  await query(identity(seller));
  await run(`select public.review_fulfillment_package_quality('${owner}',null,'${store}','${receipt.receipt_id}',${lit(stamp)},${json({decision:'release',inspection_reference:'BACKORDER-TEST-QC',review_notes:'Fictional physical checks',package_count:2,identity_checked:true,condition_checked:true,expiry_checked:true})},'${randomUUID()}') value`);
  // A regular buyer catalog, not the pilot assembly policy, independently
  // authorizes future replenishment of an already approved package.
  const catalogSnapshot=await run(`select public.read_fulfillment_buyer_catalog_review('${owner}','${account}','${variant}','${receipt.batch_id}') value`);
  const approved=catalogSnapshot.pricing.approved_pack_terms;
  const catalogTerms={unit_price_cents:approved.unit_price_cents,minimum_quantity:approved.minimum_quantity,quantity_increment:approved.quantity_increment,maximum_quantity:approved.maximum_quantity,price_tiers:[]};
  await run(`select public.confirm_fulfillment_buyer_catalog('${owner}','${account}','${variant}','${receipt.batch_id}',${json(catalogSnapshot)},${json(catalogTerms)},${json({reference:'SYNTHETIC-BACKORDER-CATALOG',notes:'Fictional registered pack reviewed',account_source_checked:true,pack_lot_checked:true,prices_checked:true})},'${randomUUID()}') value`);
  await query(identity(buyer));const ordinary=(await run(rpc('review',null,{[variant]:3}))).review;assert.ok(ordinary.lines[0].catalog_approval_id);checks++;assert.equal(ordinary.lines[0].offer_id,undefined);checks++;
  await query('reset role');
  for(const [column,value,restore] of [['refunded_amount_cents','1','0'],['stripe_dispute_status',"'needs_response'",'null']]){
   await query(`update payment_transactions set ${column}=${value} where id='${tx}'`);await query(identity(buyer));eq((await run(rpc('read',request))).document.status,'payment_review');await query(identity(seller));await fail(allocate,'23514');await query('reset role');await query(`update payment_transactions set ${column}=${restore} where id='${tx}'`);
  }
  await query(identity(seller));
  const allocated=await run(allocate);eq(allocated.status,'stock_allocated');eq(await run(allocate),allocated);
  await query('reset role');eq(await run(`select quantity_available value from batches where id='${receipt.batch_id}'`),1);
  eq(Number(await run(`select count(*) value from order_inventory_reservations where order_id='${saved.order_id}' and status='allocated'`)),1);
  eq(await run(`select status value from fulfillment_linked_orders where retail_order_id='${saved.order_id}'`),'active');
  eq(Number(await run(`select count(*) value from payment_transactions where order_id='${saved.order_id}'`)),1);
  eq(await run("select has_table_privilege('authenticated','app_private.supplier_backorders','select') value"),false);
  eq(await run("select has_function_privilege('anon','public.supplier_backorder_checkout(uuid,uuid,text,jsonb)','execute') value"),false);
  eq(await run("select has_function_privilege('authenticated','public.attach_supplier_backorder_session(uuid,uuid,text)','execute') value"),false);
  eq(await run("select strpos(pg_get_functiondef('public.read_client_purchase_workspace(uuid,uuid)'::regprocedure),'supplier_backorders')>0 value"),false);
  eq(await run("select strpos(pg_get_functiondef('public.read_client_purchase_workspace_v2(uuid,uuid)'::regprocedure),'supplier_backorders')>0 value"),true);
  await query(identity(buyer));eq((await run(rpc('read',request))).document.status,'stock_allocated');
 });
 // Real overlap: the first confirmation retains the buyer lock while a second
 // process attempts the identical original request. A retry recovers one order.
 await adapter.exec(providerSeed);
 const rpc=`select public.supplier_backorder_checkout('${account}','${request}','confirm',
 (public.supplier_backorder_checkout('${account}',null,'review',${json({[variant]:1})}))->'review')`;
 const first=adapter.spawnSql(`begin;${identity(buyer)}${rpc};select pg_advisory_xact_lock(731941);select pg_sleep(1);commit;`);
 for(let i=0;i<150;i++){
  const locked=(await adapter.exec("select exists(select 1 from pg_locks where locktype='advisory' and objid=731941 and granted);")).trim();
  if(locked==='t'||locked==='true')break;
  if(i===149)throw Error('First backorder confirmation never reached its overlap barrier');
  await delay(20);
 }
 const duplicate=await adapter.spawnSql(`begin;${identity(buyer)}${rpc};commit;`).done;
 eq(duplicate.status,1);assert.match(duplicate.stderr,/40001|55P03/);checks++;
 eq((await first.done).status,0);
 const retry=await adapter.spawnSql(`begin;${identity(buyer)}${rpc};commit;`).done;eq(retry.status,0);
 eq((await adapter.exec(`select count(*) from app_private.supplier_backorders where account_id='${account}' and request_id='${request}';`)).trim(),'1');
 console.log(`Supplier backorders: ${checks} native payment, stock, quarantine, idempotency and concurrent confirmation checks passed.`);
 return checks;
}
