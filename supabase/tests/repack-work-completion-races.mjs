import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// The native runner supplies only its new disposable loopback database clone.
export async function runRepackWorkCompletionRaces(adapter,here) {
  await adapter.exec(readFileSync(join(here,'repack-work-completion.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
  const actor='df100000-0000-4000-8000-000000000001',other='df100000-0000-4000-8000-000000000002',buyer='df100000-0000-4000-8000-000000000003';
  const owner='df200000-0000-4000-8000-000000000001',location='df500000-0000-4000-8000-000000000001';
  const variant='df700000-0000-4000-8000-000000000010',account='dfe00000-0000-4000-8000-000000000001';
  const refs=JSON.parse((await adapter.exec(`select jsonb_object_agg(r.receiving_reference,jsonb_build_object('work',w.id,'batch',w.source_batch_id,
    'remaining',w.source_quantity-(w.plan_at_stage->'source'->>'package_count')::integer,'plan',w.plan_at_stage))
    from app_private.fulfillment_repack_work w join app_private.fulfillment_package_receipts r on r.id=w.source_receipt_id
    where r.receiving_reference like 'RACE-%';`)).trim());
  const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
  const key=n=>`dff30000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.6);`;
  const requestLock=n=>`select pg_advisory_xact_lock(hashtextextended('${actor}:${key(n)}',0));`;
  const complete=(name,n)=>{const r=refs[name];return `select public.complete_fulfillment_repack_work('${owner}',null,'${location}','${r.work}',1,
    '${JSON.stringify({remaining_source_packages_counted:r.remaining,outputs_counted:r.plan.outputs.map(o=>({variant_id:o.variant_id,package_count:o.package_count})),
      physically_repacked:true,remaining_packages_untouched:true,identity_checked:true,condition_checked:true,expiry_checked:true,
      inspection_reference:'CONCURRENT-COMPLETION',notes:'Synthetic finished outputs and untouched source counted'})}','${key(n)}');`;};
  const cancel=(name,n)=>`select public.cancel_untouched_fulfillment_repack_work('${owner}',null,'${location}','${refs[name].work}',1,
    '{"source_packages_counted":3,"goods_untouched":true,"identity_checked":true,"condition_checked":true,"inspection_reference":"CONCURRENT-CANCEL","notes":"Synthetic untouched original packages counted"}','${key(n)}');`;
  const parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{')));
  const scalar=async sql=>(await adapter.exec(sql)).trim();
  const stock=name=>scalar(`select status||':'||quantity_available from public.batches where id='${refs[name].batch}';`);
  const state=name=>scalar(`select status from app_private.fulfillment_repack_work where id='${refs[name].work}';`);
  const consumption=name=>scalar(`select count(*) from public.fulfillment_stock_ledger where batch_id='${refs[name].batch}' and event_type='package_repack_consume';`);
  let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},ne=(...a)=>{assert.notEqual(...a);checks++;},match=(...a)=>{assert.match(...a);checks++;};
  const first=adapter.spawnSql(`begin;${identity(actor)}${requestLock(1)}${notice}${complete('RACE-SAME',1)}commit;`);
  await first.waitLock();const retry=adapter.spawnSql(`begin;${identity(actor)}${complete('RACE-SAME',1)}commit;`);
  const [a,b]=await Promise.all([first.done,retry.done]);
  eq(a.status,0,a.stderr);eq(b.status,0,b.stderr);eq(parse(a.stdout).conversion.repack_event_id,parse(b.stdout).conversion.repack_event_id);
  eq(parse(b.stdout).replayed,true);eq(await stock('RACE-SAME'),'available:2');eq(await consumption('RACE-SAME'),'1');
  eq(await scalar(`select count(*) from app_private.fulfillment_repack_work_events where work_id='${refs['RACE-SAME'].work}';`),'2');
  const winner=adapter.spawnSql(`begin;${identity(actor)}${complete('RACE-COMPETE',2)}${notice}commit;`);
  await winner.waitLock();const competing=adapter.spawnSql(`begin;${identity(actor)}${complete('RACE-COMPETE',3)}commit;`);
  const [c,d]=await Promise.all([winner.done,competing.done]);
  eq(c.status,0,c.stderr);ne(d.status,0);match(d.stderr,/fulfillment_repack_work_not_staged/);eq(await consumption('RACE-COMPETE'),'1');
  const finishFirst=adapter.spawnSql(`begin;${identity(actor)}${complete('RACE-CANCEL',4)}${notice}commit;`);
  await finishFirst.waitLock();const cancelLater=adapter.spawnSql(`begin;${identity(actor)}${cancel('RACE-CANCEL',5)}commit;`);
  const [e,f]=await Promise.all([finishFirst.done,cancelLater.done]);
  eq(e.status,0,e.stderr);ne(f.status,0);match(f.stderr,/fulfillment_repack_work_not_staged/);eq(await state('RACE-CANCEL'),'completed');eq(await stock('RACE-CANCEL'),'available:2');
  const cancelFirst=adapter.spawnSql(`begin;${identity(actor)}${cancel('RACE-CANCEL-FIRST',6)}${notice}commit;`);
  await cancelFirst.waitLock();const finishLater=adapter.spawnSql(`begin;${identity(actor)}${complete('RACE-CANCEL-FIRST',7)}commit;`);
  const [g,h]=await Promise.all([cancelFirst.done,finishLater.done]);
  eq(g.status,0,g.stderr);ne(h.status,0);match(h.stderr,/fulfillment_repack_work_not_staged/);eq(await state('RACE-CANCEL-FIRST'),'cancelled');
  eq(await stock('RACE-CANCEL-FIRST'),'available:3');eq(await consumption('RACE-CANCEL-FIRST'),'0');
  const hold=adapter.spawnSql(`begin;select 1 from public.batches where id='${refs['RACE-HOLD'].batch}' for update;${notice}
    update public.batches set status='held' where id='${refs['RACE-HOLD'].batch}';commit;`);
  await hold.waitLock();const stale=adapter.spawnSql(`begin;${identity(actor)}${complete('RACE-HOLD',8)}commit;`);
  const [i,j]=await Promise.all([hold.done,stale.done]);
  eq(i.status,0,i.stderr);ne(j.status,0);match(j.stderr,/fulfillment_repack_work_changed/);eq(await stock('RACE-HOLD'),'held:3');eq(await state('RACE-HOLD'),'staged');
  const demote=adapter.spawnSql(`begin;${requestLock(9)}${notice}update public.fulfillment_location_assignments set role='receiver'
    where client_membership_id='df300000-0000-4000-8000-000000000001';commit;`);
  await demote.waitLock();const revoked=adapter.spawnSql(`begin;${identity(actor)}${complete('RACE-REVOKE',9)}commit;`);
  const [k,l]=await Promise.all([demote.done,revoked.done]);
  eq(k.status,0,k.stderr);ne(l.status,0);match(l.stderr,/fulfillment_quality_manager_required/);eq(await stock('RACE-REVOKE'),'held:3');
  const replayDenied=await adapter.spawnSql(`begin;${identity(actor)}${complete('RACE-SAME',1)}commit;`).done;
  ne(replayDenied.status,0);match(replayDenied.stderr,/fulfillment_quality_manager_required/);
  await adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000001';`);
  const archive=adapter.spawnSql(`begin;select 1 from public.product_variants where id='df700000-0000-4000-8000-000000000006' for update;${notice}
    update public.product_variants set status='archived' where id='df700000-0000-4000-8000-000000000006';commit;`);
  await archive.waitLock();const badTarget=adapter.spawnSql(`begin;${identity(actor)}${complete('RACE-TARGET',10)}commit;`);
  const [m,n]=await Promise.all([archive.done,badTarget.done]);
  eq(m.status,0,m.stderr);ne(n.status,0);match(n.stderr,/fulfillment_repack_target_pack_required/);eq(await stock('RACE-TARGET'),'held:3');eq(await consumption('RACE-TARGET'),'0');
  await adapter.exec(`update public.product_variants set status='hidden' where id='df700000-0000-4000-8000-000000000006';
    update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000002';`);
  const handoff=parse(await adapter.exec(`${identity(other)}${complete('RACE-HANDOFF',11)}`));
  eq(handoff.status_at_completion,'completed');eq(await stock('RACE-HANDOFF'),'available:2');
  eq(await scalar(`select actor_user_id::text from app_private.fulfillment_package_repack_events where id='${handoff.conversion.repack_event_id}';`),other);
  eq(await scalar(`select created_by::text from app_private.fulfillment_repack_work where id='${refs['RACE-HANDOFF'].work}';`),actor);

  // These explicit buyer/catalog/pricing fixtures exist only in this clone.
  await adapter.exec(`insert into auth.users(id,email,email_confirmed_at) values('${buyer}','completion-buyer@example.test',now());
    insert into public.profiles(id,email) values('${buyer}','completion-buyer@example.test');
    insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) values('${owner}','standard','${actor}','Synthetic completion race');
    insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled) values('${owner}','completion-races','Synthetic completion portal',true);
    insert into public.customers(id,tenant_id,email) values('dfc00000-0000-4000-8000-000000000002','${owner}','completion-buyer@example.test');
    insert into public.customer_addresses(id,tenant_id,customer_id,line1,city,region,postal_code,country)
      values('dfd00000-0000-4000-8000-000000000001','${owner}','dfc00000-0000-4000-8000-000000000002','100 Fictional Road','Reno','NV','89501','US');
    insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,currency,shipping_cents,tax_basis_points,fulfillment_location_id)
      values('${account}','${owner}','dfc00000-0000-4000-8000-000000000002','dfd00000-0000-4000-8000-000000000001','Synthetic buyer',true,'USD',0,0,'${location}');
    insert into public.bulk_buyer_members(account_id,user_id) values('${account}','${buyer}');
    update public.products set status='active',public_visible=true where id='df600000-0000-4000-8000-000000000001';
    update public.product_variants set status='active',public_visible=true where product_id='df600000-0000-4000-8000-000000000001';
    insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity)
      values('${account}','${owner}','${variant}','${refs['RACE-ORDER'].batch}',100,1,1,3),('${account}','${owner}','${variant}','${refs['RACE-FULL'].batch}',100,1,1,3);`);
  const order=(name,n)=>`select public.submit_bulk_buyer_order('${key(n)}','${account}','[{"variant_id":"${variant}","batch_id":"${refs[name].batch}","quantity":1}]',100);`;
  // Hold the actual completion transaction until checkout has returned. A
  // notice plus a fixed sleep can commit before a slow contender connects.
  await assert.doesNotReject(()=>adapter.withCommittedSql(`${identity(actor)}${complete('RACE-ORDER',12)}`,async()=>{
    const p=await adapter.spawnSql(`begin;${identity(buyer)}${order('RACE-ORDER',13)}commit;`).done;
    ne(p.status,0);match(p.stderr,/bulk_buyer_stock_or_quantity_invalid/);
  }));checks++;
  const afterOrder=parse(await adapter.exec(`${identity(buyer)}${order('RACE-ORDER',13)}`));
  assert.ok(afterOrder.order_id);checks++;eq(await stock('RACE-ORDER'),'available:1');eq(await consumption('RACE-ORDER'),'1');
  eq(await scalar(`select sum(quantity) from public.order_inventory_reservations where batch_id='${refs['RACE-ORDER'].batch}' and status='allocated';`),'1');
  await assert.doesNotReject(()=>adapter.withCommittedSql(`${identity(actor)}${complete('RACE-FULL',14)}`,async()=>{
    const r=await adapter.spawnSql(`begin;${identity(buyer)}${order('RACE-FULL',15)}commit;`).done;
    ne(r.status,0);match(r.stderr,/bulk_buyer_stock_or_quantity_invalid/);
  }));checks++;eq(await stock('RACE-FULL'),'depleted:0');
  const afterFull=await adapter.spawnSql(`begin;${identity(buyer)}${order('RACE-FULL',15)}commit;`).done;
  ne(afterFull.status,0);match(afterFull.stderr,/bulk_buyer_stock_or_quantity_invalid/);
  eq(await scalar(`select count(*) from public.order_inventory_reservations where batch_id='${refs['RACE-FULL'].batch}';`),'0');
  eq(await scalar(`select count(*) from public.batches b join app_private.fulfillment_package_repack_outputs x on x.batch_id=b.id
    where b.status<>'quarantined' or b.quantity_available<>0;`),'0');
  eq(await scalar(`select count(*) from public.fulfillment_stock_ledger l join app_private.fulfillment_package_repack_outputs x on x.batch_id=l.batch_id;`),'0');
  eq(await scalar('select count(*) from public.payment_transactions;'),'0');
  console.log(`Concurrent held-work completion: same-key once, competing/cancel winners, later hold/revocation/output archive denial, authorized handoff, real checkout sees no pre-deduction gap and cannot buy consumed kits (${checks} assertions).`);
  return checks;
}
