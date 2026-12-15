import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
export async function runCustomerCancellationContracts(adapter,here){
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',other='cb100000-0000-4000-8000-000000000003',seller='cb100000-0000-4000-8000-000000000001',variant='cb600000-0000-4000-8000-000000000001',batch='cb700000-0000-4000-8000-000000000001';
 const identity=(actor=buyer)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),quote=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`;
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},deep=(...v)=>{assert.deepEqual(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;},deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`),lines=[{variant_id:variant,batch_id:batch,quantity:2}];
 await adapter.exec(`update public.tenants set status='active';update public.fulfillment_provider_accounts set status='active';update app_private.organization_pricing_settings set mode='standard' where tenant_id='${owner}';
  update public.bulk_buyer_accounts set shipping_cents=0,tax_basis_points=0 where id='${account}';update public.bulk_buyer_catalog set unit_price_cents=1000,minimum_quantity=1,quantity_increment=1,maximum_quantity=20,price_tiers='[]' where account_id='${account}';`);
 const create=async()=>parse(await adapter.exec(`${identity()}select public.submit_bulk_buyer_order(gen_random_uuid(),'${account}',${quote(lines)},2000,'Fictional cancellation contract');`)).order_id;
 const cancel=(order,key)=>`select public.cancel_bulk_buyer_order('${order}','${key}');`,readSql=order=>`select public.read_customer_order_cancellation('${account}','${order}');`,read=async order=>parse(await adapter.exec(identity()+readSql(order)));
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(b) order by id) from public.batches b),(select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b),
  (select jsonb_agg(to_jsonb(l) order by id) from public.fulfillment_stock_ledger l),(select jsonb_agg(to_jsonb(o) order by id) from public.orders o),
  (select jsonb_agg(to_jsonb(r) order by id) from public.order_inventory_reservations r),(select jsonb_agg(to_jsonb(l) order by id) from public.fulfillment_linked_orders l),
  (select count(*) from public.bulk_buyer_audit),(select count(*) from public.fulfillment_linked_order_events),(select count(*) from public.order_status_events),
  (select count(*) from app_private.customer_order_cancellations),(select count(*) from public.payment_transactions),(select count(*) from public.shipments));`);
 for(const role of ['authenticated','anon','service_role']){
  eq(await scalar(`select has_function_privilege('${role}','public.read_customer_order_cancellation(uuid,uuid)','EXECUTE');`),role==='authenticated'?'true':'false');
  for(const privilege of ['SELECT','INSERT','UPDATE','DELETE'])eq(await scalar(`select has_table_privilege('${role}','app_private.customer_order_cancellations','${privilege}');`),'false');
  for(const signature of ['record_customer_order_cancellation(uuid,uuid,uuid)','guard_customer_cancellation_access(uuid,uuid,uuid)','customer_cancellation_snapshot(uuid)','customer_cancellation_released_lines(uuid,uuid,uuid)'])eq(await scalar(`select has_function_privilege('${role}','app_private.${signature}','EXECUTE');`),'false');
 }
 const order=await create(),key=randomUUID(),uncancelled=await state();eq((await read(order)).cancellation,null);eq(await state(),uncancelled);
 eq(parse(await adapter.exec(identity()+cancel(order,key))).status,'cancelled');const proof=await read(order),saved=proof.cancellation;
 const {CustomerCancellationReadSchema}=loadProduction('lib/customer-portal/cancellation-contracts.ts');ok(CustomerCancellationReadSchema.safeParse(proof).success);
 eq(saved.order_id,order);eq(saved.request_id,key);eq(saved.actor_user_id,buyer);eq(saved.released_lines.length,1);eq(saved.released_lines[0].quantity,2);eq(saved.released_lines[0].batch_id,batch);eq(saved.snapshot.payment_status_at_cancellation,'pending');eq(saved.snapshot.payment_transaction_count,0);eq(saved.snapshot.shipment_count,0);
 eq(await scalar(`select quantity_delta from public.fulfillment_stock_ledger where id='${saved.released_lines[0].release_ledger_id}';`),'2');
 const committed=await state();for(const request of [key,randomUUID()]){eq(parse(await adapter.exec(identity()+cancel(order,request))).status,'cancelled');deep((await read(order)).cancellation,saved);eq(await state(),committed);}
 for(const actor of [other,seller])await deny(identity(actor)+readSql(order),/42501/);
 await adapter.exec(`insert into public.bulk_buyer_members(account_id,user_id) values('${account}','${other}');`);await deny(identity(other)+readSql(order),/42501/);await deny(identity(other)+cancel(order,randomUUID()),/42501/);eq(await state(),committed);
 for(const role of ['anon','service_role'])await deny(`set role ${role};${readSql(order)}`,/42501/);
 await deny(`${identity()}select public.read_customer_order_cancellation('${account}',null);`,/22023/);
 for(const sql of [
  `update app_private.customer_order_cancellations set snapshot='{}' where order_id='${order}';`,
  `delete from app_private.customer_order_cancellations where order_id='${order}';`,
  `update public.bulk_buyer_audit set actor_id='${other}' where id='${saved.audit_id}';`,
  `delete from public.bulk_buyer_audit where id='${saved.audit_id}';`,
  `update public.bulk_buyer_orders set request_payload='{}' where order_id='${order}';`,
  `delete from public.bulk_buyer_orders where order_id='${order}';`])await deny(sql,/immutable/);
 eq(await state(),committed);
 // Historical release proof survives later commerce/lot holds, not revocation.
 await adapter.exec(`update public.customers set status='blocked' where id=(select customer_id from public.bulk_buyer_accounts where id='${account}');update public.batches set status='recalled' where id='${batch}';`);
 deep((await read(order)).cancellation,saved);await adapter.exec(`update public.customers set status='active' where id=(select customer_id from public.bulk_buyer_accounts where id='${account}');update public.batches set status='available' where id='${batch}';`);
 await adapter.exec(`update public.bulk_buyer_members set active=false where account_id='${account}' and user_id='${buyer}';`);await deny(identity()+readSql(order),/42501/);await deny(identity()+cancel(order,key),/42501/);await adapter.exec(`update public.bulk_buyer_members set active=true where account_id='${account}' and user_id='${buyer}';`);
 // A late failure rolls back stock releases, statuses, audits AND new proof.
 const failOrder=await create();await adapter.exec(`create function public.synthetic_cancel_fail() returns trigger language plpgsql as $$begin raise exception 'synthetic_cancel_fail' using errcode='23514';end$$;create trigger synthetic_cancel_fail before insert on app_private.customer_order_cancellations for each row execute function public.synthetic_cancel_fail();`);
 const beforeFail=await state();await deny(identity()+cancel(failOrder,randomUUID()),/synthetic_cancel_fail/);eq(await state(),beforeFail);eq((await read(failOrder)).cancellation,null);await adapter.exec('drop trigger synthetic_cancel_fail on app_private.customer_order_cancellations;drop function public.synthetic_cancel_fail();');
 await adapter.exec(`create function public.synthetic_cancel_bad() returns trigger language plpgsql as $$begin new.snapshot:=jsonb_set(new.snapshot,'{total_cents}','1');return new;end$$;create trigger synthetic_cancel_bad before insert on app_private.customer_order_cancellations for each row execute function public.synthetic_cancel_bad();`);
 await deny(identity()+cancel(failOrder,randomUUID()),/customer_cancellation_binding_required/);eq(await state(),beforeFail);await adapter.exec('drop trigger synthetic_cancel_bad on app_private.customer_order_cancellations;drop function public.synthetic_cancel_bad();');
 // Actual action commit + denied follow-up remains uncertain. Read recovery
 // proves the original operation without another cancellation/stock mutation.
 let denyProof=true;const calls=[],invalidations=[],session=async()=>({user:{id:buyer},client:{rpc:async(name,args)=>{
  calls.push(name);if(name==='cancel_bulk_buyer_order'){const r=await adapter.spawnSql(identity()+cancel(args.p_order,args.p_request)).done;return r.status?{error:{code:r.stderr.slice(0,5)}}:{data:parse(r.stdout)};}
  if(denyProof&&(await read(args.p_order)).cancellation){denyProof=false;return {error:{code:'42501',message:'PRIVATE_PROOF_FAILURE'}};}
  return {data:await read(args.p_order)};
 }}});
 const actions=loadProduction('app/order/cancellation-actions.ts',{'@/lib/customer-portal/data':{getCustomerPortalSession:session},'./data':{getCustomerPortalSession:session},'next/cache':{revalidatePath:p=>invalidations.push(p)}}),form=new FormData(),appKey=randomUUID();
 for(const[k,v]of Object.entries({actorId:buyer,accountId:account,orderId:failOrder,requestId:appKey,confirm:'yes'}))form.set(k,v);
 const unverified=await actions.confirmCustomerCancellationAction({},form);eq(unverified.uncertain,true);eq(unverified.saved,undefined);eq(invalidations.length,0);const actionState=await state(),writes=calls.filter(n=>n==='cancel_bulk_buyer_order').length;
 const recovered=await actions.recoverCustomerCancellationAction({},form);ok(recovered.saved,recovered.error);eq(recovered.saved.request_id,appKey);eq(calls.filter(n=>n==='cancel_bulk_buyer_order').length,writes);eq(await state(),actionState);
 const retry=await actions.confirmCustomerCancellationAction({},form);eq(retry.saved.request_id,appKey);eq(retry.replayed,true);eq(calls.filter(n=>n==='cancel_bulk_buyer_order').length,writes);eq(await state(),actionState);
 // The retained application export cannot bypass proof, and the real recovery
 // page reads the original native receipt without releasing any stock again.
 const mocks={'@/lib/customer-portal/data':{getCustomerPortalSession:session},'./data':{getCustomerPortalSession:session},'next/cache':{revalidatePath:p=>invalidations.push(p)}};
 const legacy=loadProduction('app/order/actions.ts',mocks),oldForm=new FormData();for(const[k,v]of form)oldForm.append(k,v);oldForm.delete('actorId');oldForm.delete('confirm');oldForm.set('portal','customer-test');const oldCalls=calls.length;
 ok((await legacy.cancelCustomerOrderAction(oldForm)).error);eq(calls.length,oldCalls);eq((await legacy.cancelCustomerOrderAction(form)).saved.request_id,appKey);eq(calls.filter(n=>n==='cancel_bulk_buyer_order').length,writes);eq(await state(),actionState);
 const Recovery=()=>null,find=(node)=>{if(!node||typeof node!=='object')return null;if(node.type===Recovery)return node;for(const child of React.Children.toArray(node.props?.children)){const found=find(child);if(found)return found;}return null;};
 const {default:Page}=loadProduction('app/order/cancellations/page.tsx',{...mocks,'@/components/customer-portal/cancellation':{CustomerCancellationRecovery:Recovery},'next/link':{__esModule:true,default:()=>null},'@/lib/supabase/server':{createSupabaseServerClient:async()=>({auth:{getUser:async()=>({data:{user:{id:buyer,email:'fictional@example.invalid'}}})}})}});
 const page=await Page({searchParams:Promise.resolve({account,order:failOrder,request:appKey})}),detail=find(page);ok(detail);eq(detail.props.incoming.request_id,appKey);eq(detail.props.unavailable,false);eq(detail.props.actorId,buyer);eq(await state(),actionState);
 const {CustomerCancellationSaved}=loadProduction('components/customer-portal/cancellation.tsx',{'next/navigation':{useRouter:()=>({refresh(){}})}}),html=renderToStaticMarkup(React.createElement(CustomerCancellationSaved,{saved:detail.props.incoming}));ok(html.includes('Verified cancellation confirmation'));ok(html.includes('not current sellable availability'));ok(html.includes(appKey));
 await adapter.exec(`update public.bulk_buyer_members set active=false where account_id='${account}' and user_id='${buyer}';`);const unavailable=find(await Page({searchParams:Promise.resolve({account,order:failOrder})}));eq(unavailable.props.unavailable,true);eq(unavailable.props.incoming,null);eq(await state(),actionState);await adapter.exec(`update public.bulk_buyer_members set active=true where account_id='${account}' and user_id='${buyer}';`);
 // Multiple orders can reuse a key: preserve the existing ORDER/request
 // namespace, never invent an account/global cancellation-key constraint.
 const parallelOrder=await create();await adapter.exec(identity()+cancel(parallelOrder,key));eq((await read(parallelOrder)).cancellation.request_id,key);
 const raceOrder=await create(),raceKeys=[randomUUID(),randomUUID()],race=await Promise.all(raceKeys.map(k=>adapter.spawnSql(identity()+cancel(raceOrder,k)).done));for(const r of race)eq(r.status,0,r.stderr);
 const raceProof=(await read(raceOrder)).cancellation;ok(raceKeys.includes(raceProof.request_id));eq(await scalar(`select count(*) from public.fulfillment_stock_ledger where source_id='${raceOrder}' and event_type='bulk_order_release';`),'1');eq(await scalar(`select count(*) from public.bulk_buyer_audit where subject_id='${raceOrder}' and action='order_cancelled';`),'1');
 // Observe a real blocked order-lock wait before revoking authority. Recheck
 // must deny BOTH a fresh cancellation and an already-cancelled replay.
 async function blocked(order){for(let n=0;n<300;n++){if(await scalar(`select exists(select 1 from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query like '%${order}%');`)==='true')return;await delay(20);}throw Error('Cancellation contender did not reach its real order lock wait');}
 for(const replay of [false,true]){
  const target=replay?order:await create();let pending;const before=await state();
  await adapter.withHeldSql(`select id from public.orders where id='${target}' for update;`,async()=>{pending=adapter.spawnSql(identity()+cancel(target,randomUUID()));await blocked(target);await adapter.exec(`update public.bulk_buyer_members set active=false where account_id='${account}' and user_id='${buyer}';`);});
  const outcome=await pending.done;eq(outcome.status,1);ok(/42501/.test(outcome.stderr));eq(await state(),before);await adapter.exec(`update public.bulk_buyer_members set active=true where account_id='${account}' and user_id='${buyer}';`);
 }
 const paidOrder=await create();await adapter.exec(`update public.orders set payment_status='paid' where id='${paidOrder}';`);const paidState=await state();await deny(identity()+cancel(paidOrder,randomUUID()),/requires_review/);eq(await state(),paidState);eq((await read(paidOrder)).cancellation,null);
 const noHoldOrder=await create();await adapter.exec(`update public.fulfillment_linked_orders set hold_code=null where retail_order_id='${noHoldOrder}';`);const noHoldState=await state();await deny(identity()+cancel(noHoldOrder,randomUUID()),/requires_review/);eq(await state(),noHoldState);eq((await read(noHoldOrder)).cancellation,null);
 // Isolated rollback-only mutation probe proves why the NULL-safe predicate
 // matters: restoring '<>' allows the same malformed hold to fall through.
 const safeDefinition=await scalar(`select pg_get_functiondef('public.cancel_bulk_buyer_order(uuid,uuid)'::regprocedure);`),safeHold="link.hold_code is distinct from 'payment_review'";ok(safeDefinition.includes(safeHold));
 const mutant=parse(await adapter.exec(`begin;${safeDefinition.replace(safeHold,"link.hold_code <> 'payment_review'")};${identity()}${cancel(noHoldOrder,randomUUID())}set constraints all immediate;rollback;`));eq(mutant.status,'cancelled');eq(await state(),noHoldState);
 const busyOrder=await create();await adapter.withHeldSql(`select id from public.orders where id='${busyOrder}' for update;`,async()=>{await deny(identity()+readSql(busyOrder),/customer_cancellation_busy/);});eq((await read(busyOrder)).cancellation,null);
 // A genuine old cancellation with capture absent is NOT backfilled by read
 // or retry. Keep the exact supported routine/ACL after this isolated probe.
 const definition=await scalar(`select pg_get_functiondef('public.cancel_bulk_buyer_order(uuid,uuid)'::regprocedure);`),needle='  perform app_private.record_customer_order_cancellation(p_order,actor,p_request);';ok(definition.includes(needle));await adapter.exec(definition.replace(needle,''));
 const legacyOrder=await create(),legacyKey=randomUUID();await adapter.exec(identity()+cancel(legacyOrder,legacyKey));await adapter.exec(definition);const legacyState=await state();eq((await read(legacyOrder)).cancellation,null);await adapter.exec(identity()+cancel(legacyOrder,legacyKey));eq((await read(legacyOrder)).cancellation,null);eq(await state(),legacyState);
 console.log(`Customer cancellation evidence: ${checks} real original-key/ACL/atomic-release/audit/rollback/recovery/concurrency/revocation/no-backfill assertions passed.`);return checks;
}
