import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
// Only the runner-owned native loopback clone is accepted. No provider API,
// signed live event, payment credential or hosted connection is used here.
export async function runCustomerCancellationPaymentRaces(adapter,here){
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',staff='cb100000-0000-4000-8000-000000000001',variant='cb600000-0000-4000-8000-000000000001',batch='cb700000-0000-4000-8000-000000000001',provider='e0490000-0000-4000-8000-000000000001';
 const identity=actor=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`,service="set role service_role;set request.jwt.claim.role='service_role';set request.jwt.claims='{\"role\":\"service_role\"}';";
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),quote=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`;
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},deep=(...v)=>{assert.deepEqual(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;},denied=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;return r;};
 await adapter.exec(`update public.tenants set status='active';update public.fulfillment_provider_accounts set status='active';update app_private.organization_pricing_settings set mode='standard' where tenant_id='${owner}';update public.bulk_buyer_accounts set shipping_cents=0,tax_basis_points=0 where tenant_id='${owner}';update public.bulk_buyer_catalog set unit_price_cents=1000,minimum_quantity=1,quantity_increment=1,maximum_quantity=20,price_tiers='[]' where tenant_id='${owner}';
 insert into public.payment_providers(id,tenant_id,provider_type,status,display_name,config_public,is_default,onboarding_status,health_status,environment,external_account_id) values('${provider}','${owner}','stripe_direct','active','Fictional race merchant','{"testMode":true}',false,'connected','healthy','test','acct_fictional_cancellation_race');`);
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`),create=async()=>parse(await adapter.exec(`${identity(buyer)}select public.submit_bulk_buyer_order(gen_random_uuid(),'${account}',${quote([{variant_id:variant,batch_id:batch,quantity:2}])},2000,'Fictional cancellation/payment race');`)).order_id;
 const cancel=(order,key)=>`${identity(buyer)}select public.cancel_bulk_buyer_order('${order}','${key}');`,read=async order=>parse(await adapter.exec(`${identity(buyer)}select public.read_customer_order_cancellation('${account}','${order}');`));
 const payment=(order)=>({order,id:randomUUID(),external:`pi_fictional_${randomUUID().replaceAll('-','')}`,event:`evt_fictional_${randomUUID().replaceAll('-','')}`,digest:createHash('sha256').update(`fictional-${order}`).digest('hex')});
 // This row models an existing server-created payment attempt. The customer
 // payment-initiation UI is NOT implemented or authorized by this fixture.
 const insertPayment=p=>`insert into public.payment_transactions(id,tenant_id,order_id,provider_id,provider_type,external_id,status,amount_cents,currency) values('${p.id}','${owner}','${p.order}','${provider}','stripe_direct','${p.external}','pending',2000,'USD');`;
 const paid=p=>`${service}select to_jsonb(r) from public.process_verified_payment_webhook('stripe_direct','${p.external}','${p.event}','payment_intent.succeeded','paid','{"fixture":"cancellation-payment-race"}','${owner}','${p.order}','${p.id}','${provider}','acct_fictional_cancellation_race',2000,'USD','${p.digest}') r;`;
 const dispatch=(order,key=randomUUID())=>`${identity(staff)}select public.record_bulk_warehouse_shipment('${order}','${key}','Fictional carrier','FICTIONAL-TRACKING');`;
 const stock=order=>scalar(`select jsonb_build_array((select quantity_available from public.batches where id='${batch}'),(select jsonb_agg(to_jsonb(s) order by s.id) from public.fulfillment_stock_balances s where batch_id='${batch}'),(select jsonb_agg(to_jsonb(r) order by r.id) from public.order_inventory_reservations r where order_id='${order}'),(select jsonb_agg(to_jsonb(l) order by l.id) from public.fulfillment_stock_ledger l where source_id='${order}'));`);
 const full=order=>scalar(`select jsonb_build_array((select to_jsonb(o) from public.orders o where id='${order}'),(select to_jsonb(l) from public.fulfillment_linked_orders l where retail_order_id='${order}'),(select jsonb_agg(to_jsonb(t) order by t.id) from public.payment_transactions t where order_id='${order}'),(select jsonb_agg(to_jsonb(h) order by h.id) from public.order_payment_review_holds h where order_id='${order}'),(select count(*) from public.webhook_events),(select count(*) from public.payment_transaction_reconciliation_proofs),(select count(*) from public.shipments),(select count(*) from public.bulk_buyer_audit),(select count(*) from app_private.customer_order_cancellations));`);
 // Synchronize on actual PostgreSQL blocking, not a short assumed sleep. The
 // winning transaction is committed only AFTER the contender reaches its lock.
 const blocked=async order=>{for(let n=0;n<300;n++){if(await scalar(`select exists(select 1 from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and cardinality(pg_blocking_pids(pid))>0 and query like '%${order}%');`)==='true'){checks++;return;}await delay(20);}throw Error('Expected payment/cancellation contender did not reach an actual database lock');};
 // Even a pending payment attempt blocks customer cancellation, without
 // pretending a payment is paid or lifting the existing warehouse hold.
 const pendingOrder=await create(),pending=payment(pendingOrder);await adapter.exec(insertPayment(pending));const pendingStock=await stock(pendingOrder),pendingState=await full(pendingOrder);
 await denied(cancel(pendingOrder,randomUUID()),/23514: bulk_buyer_cancellation_requires_review/);eq(await stock(pendingOrder),pendingStock);eq(await full(pendingOrder),pendingState);eq((await read(pendingOrder)).cancellation,null);await denied(dispatch(pendingOrder),/23514: bulk_shipment_not_ready/);eq(await full(pendingOrder),pendingState);
 // The actual verified-ledger routine wins the order lock; cancellation must
 // observe paid state and leave the original allocated packages untouched.
 const paidOrder=await create(),settlement=payment(paidOrder);await adapter.exec(insertPayment(settlement));const allocated=await stock(paidOrder);let cancelContender;
 await adapter.withCommittedSql(paid(settlement),async()=>{cancelContender=adapter.spawnSql(cancel(paidOrder,randomUUID()));await blocked(paidOrder);});
 const rejected=await cancelContender.done;eq(rejected.status,1);ok(/23514: bulk_buyer_cancellation_requires_review/.test(rejected.stderr));eq(await stock(paidOrder),allocated);eq((await read(paidOrder)).cancellation,null);
 eq(await scalar(`select status||':'||payment_status||':'||compliance_hold::text from public.orders where id='${paidOrder}';`),'paid:paid:false');
 eq(await scalar(`select status||':'||hold_code from public.fulfillment_linked_orders where retail_order_id='${paidOrder}';`),'review_required:payment_review');
 eq(await scalar(`select count(*) from public.payment_transaction_reconciliation_proofs where payment_transaction_id='${settlement.id}' and payload_sha256='${settlement.digest}';`),'1');eq(await scalar(`select count(*) from public.fulfillment_stock_ledger where source_id='${paidOrder}' and event_type='bulk_order_release';`),'0');
 // A paid transaction is not a buyer packing/dispatch release. The legacy
 // manual-tracking lane refuses provider-paid checkout, with no shipment stub.
 const paidState=await full(paidOrder);await denied(dispatch(paidOrder),/23514: bulk_shipment_not_ready/);eq(await full(paidOrder),paidState);const replay=parse(await adapter.exec(paid(settlement)));eq(replay.updated,false);eq(replay.reason,'already-processed');eq(await full(paidOrder),paidState);eq(await stock(paidOrder),allocated);
 // Cancellation commits while payment creation waits on its actual FK/order
 // lock. Subsequent verified-ledger settlement records money + one review hold,
 // preserving cancelled status, original stock release and immutable receipt.
 const cancelledOrder=await create(),late=payment(cancelledOrder),key=randomUUID();let paymentContender;
 await adapter.withCommittedSql(cancel(cancelledOrder,key),async()=>{paymentContender=adapter.spawnSql(insertPayment(late)+paid(late));await blocked(cancelledOrder);});
 const lateResult=await paymentContender.done;eq(lateResult.status,0,lateResult.stderr);eq(parse(lateResult.stdout).reason,'synced-review-required');
 const receipt=(await read(cancelledOrder)).cancellation;ok(receipt);eq(receipt.request_id,key);eq(receipt.snapshot.payment_status_at_cancellation,'pending');eq(receipt.snapshot.payment_transaction_count,0);eq(receipt.snapshot.shipment_count,0);
 eq(await scalar(`select status||':'||payment_status||':'||compliance_hold::text from public.orders where id='${cancelledOrder}';`),'cancelled:paid:true');
 eq(await scalar(`select status from public.fulfillment_linked_orders where retail_order_id='${cancelledOrder}';`),'cancelled');eq(await scalar(`select count(*) from public.order_payment_review_holds where order_id='${cancelledOrder}' and hold_reason='late_provider_payment' and status='open' and source_payment_transaction_id='${late.id}';`),'1');
 eq(await scalar(`select count(*) from public.payment_transaction_reconciliation_proofs where payment_transaction_id='${late.id}' and payload_sha256='${late.digest}';`),'1');eq(await scalar(`select count(*) from public.fulfillment_stock_ledger where source_id='${cancelledOrder}' and event_type='bulk_order_release';`),'1');eq(await scalar(`select count(*) from public.shipments where order_id='${cancelledOrder}';`),'0');
 const releasedStock=await stock(cancelledOrder),lateState=await full(cancelledOrder);const lateReplay=parse(await adapter.exec(paid(late)));eq(lateReplay.updated,false);eq(lateReplay.reason,'synced-review-required');eq(await full(cancelledOrder),lateState);eq(await stock(cancelledOrder),releasedStock);deep((await read(cancelledOrder)).cancellation,receipt);
 await denied(dispatch(cancelledOrder),/23514: bulk_shipment_not_ready/);eq(await stock(cancelledOrder),releasedStock);eq(await full(cancelledOrder),lateState);
 const session=async()=>({user:{id:buyer},client:{rpc:async(name,args)=>{eq(name,'read_customer_order_cancellation');eq(args.p_account,account);eq(args.p_order,cancelledOrder);return {data:await read(cancelledOrder)};}}});
 const {confirmCustomerCancellationAction}=loadProduction('app/order/cancellation-actions.ts',{'@/lib/customer-portal/data':{getCustomerPortalSession:session},'./data':{getCustomerPortalSession:session},'next/cache':{revalidatePath(){throw Error('Historical proof must not invalidate or mutate');}}}),form=new FormData();for(const[k,v]of Object.entries({accountId:account,actorId:buyer,orderId:cancelledOrder,requestId:randomUUID(),confirm:'yes'}))form.set(k,v);
 const historical=await confirmCustomerCancellationAction({},form);deep(historical.saved,receipt);eq(historical.replayed,true);eq(await stock(cancelledOrder),releasedStock);eq(await full(cancelledOrder),lateState);
 // The dispatch/cancellation lock race for an unpaid order cannot produce a
 // shipment on either side of the cancellation's commit.
 const shippingOrder=await create(),shippingKey=randomUUID();let shipmentContender;
 await adapter.withCommittedSql(cancel(shippingOrder,shippingKey),async()=>{shipmentContender=adapter.spawnSql(dispatch(shippingOrder));await blocked(shippingOrder);});const shipment=await shipmentContender.done;eq(shipment.status,1);ok(/23514: bulk_shipment_not_ready/.test(shipment.stderr));eq((await read(shippingOrder)).cancellation.request_id,shippingKey);eq(await scalar(`select count(*) from public.shipments where order_id='${shippingOrder}';`),'0');eq(await scalar(`select count(*) from public.fulfillment_stock_ledger where source_id='${shippingOrder}' and event_type='bulk_order_release';`),'1');
 console.log(`Customer cancellation/payment/dispatch races: ${checks} native verified-webhook/actual-lock/late-payment-hold/once-only-release/no-shipment assertions passed.`);return checks;
}
