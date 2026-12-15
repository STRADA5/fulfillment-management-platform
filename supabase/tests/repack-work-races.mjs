import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// Only the native runner's fresh disposable loopback clone is accepted.
export async function runRepackWorkRaces(adapter,here) {
  await adapter.exec(readFileSync(join(here,'repack-work.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
  const actor='df100000-0000-4000-8000-000000000001',buyer='df100000-0000-4000-8000-000000000003';
  const owner='df200000-0000-4000-8000-000000000001',location='df500000-0000-4000-8000-000000000001';
  const variant='df700000-0000-4000-8000-000000000010',account='dfe00000-0000-4000-8000-000000000001';
  const refs=JSON.parse((await adapter.exec(`select jsonb_object_agg(r.receiving_reference,jsonb_build_object('batch',b.id,'updated',b.updated_at,'version',s.version))
    from app_private.fulfillment_package_receipts r join public.batches b on b.id=r.batch_id join public.fulfillment_stock_balances s on s.batch_id=b.id where r.receiving_reference like 'RACE-%';`)).trim());
  const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
  const key=n=>`dff20000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.6);`;
  const requestLock=n=>`select pg_advisory_xact_lock(hashtextextended('${actor}:${key(n)}',0));`;
  const stage=(name,n,reference=name)=>{const r=refs[name];return `select public.stage_fulfillment_repack_work('${owner}',null,'${location}','${r.batch}','${r.updated}',${r.version},
    '${JSON.stringify({package_count:1,target_size:6,target_count:1,operation_reference:reference,notes:'Synthetic staging before handling',identity_checked:true,physical_work_not_started:true})}','${key(n)}');`;};
  const cancel=(work,n)=>`select public.cancel_untouched_fulfillment_repack_work('${owner}',null,'${location}','${work}',1,
    '{"source_packages_counted":3,"goods_untouched":true,"identity_checked":true,"condition_checked":true,"inspection_reference":"RACE-CANCEL","notes":"Synthetic untouched goods counted"}','${key(n)}');`;
  const parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{')));
  const scalar=async sql=>(await adapter.exec(sql)).trim();
  const stock=name=>scalar(`select status||':'||quantity_available from public.batches where id='${refs[name].batch}';`);
  const workCount=name=>scalar(`select count(*) from app_private.fulfillment_repack_work where source_batch_id='${refs[name].batch}';`);
  let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},ne=(...a)=>{assert.notEqual(...a);checks++;},match=(...a)=>{assert.match(...a);checks++;};
  const first=adapter.spawnSql(`begin;${identity(actor)}${requestLock(1)}${notice}${stage('RACE-RETRY',1)}commit;`);
  await first.waitLock();const retry=adapter.spawnSql(`begin;${identity(actor)}${stage('RACE-RETRY',1)}commit;`);
  const [a,b]=await Promise.all([first.done,retry.done]);
  eq(a.status,0,a.stderr);eq(b.status,0,b.stderr);eq(parse(a.stdout).work_id,parse(b.stdout).work_id);eq(parse(b.stdout).replayed,true);
  eq(await stock('RACE-RETRY'),'held:3');eq(await workCount('RACE-RETRY'),'1');
  eq(await scalar(`select count(*) from app_private.fulfillment_repack_work_events where work_id='${parse(a.stdout).work_id}';`),'1');
  const winner=adapter.spawnSql(`begin;${identity(actor)}${stage('RACE-CHOICE',2)}${notice}commit;`);
  await winner.waitLock();const competing=adapter.spawnSql(`begin;${identity(actor)}${stage('RACE-CHOICE',3,'OTHER-WORK')}commit;`);
  const [c,d]=await Promise.all([winner.done,competing.done]);
  eq(c.status,0,c.stderr);ne(d.status,0);match(d.stderr,/fulfillment_repack_source_changed/);eq(await workCount('RACE-CHOICE'),'1');
  const stagedCancel=parse(await adapter.exec(`${identity(actor)}${stage('RACE-CANCEL',4)}`)).work_id;
  const closing=adapter.spawnSql(`begin;${identity(actor)}${requestLock(5)}${notice}${cancel(stagedCancel,5)}commit;`);
  await closing.waitLock();const closeRetry=adapter.spawnSql(`begin;${identity(actor)}${cancel(stagedCancel,5)}commit;`);
  const [e,f]=await Promise.all([closing.done,closeRetry.done]);
  eq(e.status,0,e.stderr);eq(f.status,0,f.stderr);eq(parse(f.stdout).replayed,true);eq(await stock('RACE-CANCEL'),'available:3');
  eq(await scalar(`select count(*) from app_private.fulfillment_repack_work_events where work_id='${stagedCancel}';`),'2');

  // Bare child INSERT begins before the held source commits. The new trigger
  // must wait on the parent first, then see the newly committed active work.
  const inserted=adapter.spawnSql(`begin;${identity(actor)}${stage('RACE-INSERT',6)}${notice}commit;`);
  await inserted.waitLock();const balanceInsert=adapter.spawnSql(`begin;insert into public.fulfillment_stock_balances(stock_owner_tenant_id,location_id,batch_id,quantity_on_hand)
    values('${owner}','df500000-0000-4000-8000-000000000002','${refs['RACE-INSERT'].batch}',1);commit;`);
  const [g,h]=await Promise.all([inserted.done,balanceInsert.done]);
  eq(g.status,0,g.stderr);ne(h.status,0);match(h.stderr,/fulfillment_repack_work_stock_held/);
  eq(await scalar(`select count(*) from public.fulfillment_stock_balances where batch_id='${refs['RACE-INSERT'].batch}';`),'1');
  eq(await stock('RACE-INSERT'),'held:3');

  const demote=adapter.spawnSql(`begin;${requestLock(7)}${notice}update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000001';commit;`);
  await demote.waitLock();const stageRevoked=adapter.spawnSql(`begin;${identity(actor)}${stage('RACE-REVOKE',7)}commit;`);
  const [i,j]=await Promise.all([demote.done,stageRevoked.done]);
  eq(i.status,0,i.stderr);ne(j.status,0);match(j.stderr,/fulfillment_quality_manager_required/);eq(await stock('RACE-REVOKE'),'available:3');eq(await workCount('RACE-REVOKE'),'0');
  await adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000001';`);
  const readWork=parse(await adapter.exec(`${identity(actor)}${stage('RACE-REVOKE',8)}`)).work_id;
  const readDemote=adapter.spawnSql(`begin;select 1 from public.batches where id='${refs['RACE-REVOKE'].batch}' for update;${notice}
    update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000001';commit;`);
  await readDemote.waitLock();const reading=adapter.spawnSql(`begin;${identity(actor)}select public.read_fulfillment_repack_work('${owner}',null,'${location}','${readWork}');commit;`);
  const [k,l]=await Promise.all([readDemote.done,reading.done]);
  eq(k.status,0,k.stderr);ne(l.status,0);match(l.stderr,/fulfillment_quality_manager_required/);eq(await stock('RACE-REVOKE'),'held:3');
  await adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000001';`);

  const listing=()=>`select public.list_fulfillment_repack_work('${owner}',null,'${location}');`;
  const listDemote=adapter.spawnSql(`begin;select 1 from app_private.fulfillment_repack_work where id='${readWork}' for update;${notice}
    update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000001';commit;`);
  await listDemote.waitLock();const listRevoked=adapter.spawnSql(`begin;${identity(actor)}${listing()}commit;`);
  const [listHolder,listDenied]=await Promise.all([listDemote.done,listRevoked.done]);
  eq(listHolder.status,0,listHolder.stderr);ne(listDenied.status,0);match(listDenied.stderr,/fulfillment_quality_manager_required/);
  await adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000001';`);
  const retryWork=parse(a.stdout).work_id;
  // The listing starts with a staged row in its snapshot, waits while it is
  // closed, and must re-evaluate the status rather than returning a stale task.
  const cancelForList=adapter.spawnSql(`begin;select 1 from app_private.fulfillment_repack_work where id='${retryWork}' for update;${notice}
    ${identity(actor)}${cancel(retryWork,20)}commit;`);
  await cancelForList.waitLock();const listAfterCancel=adapter.spawnSql(`begin;${identity(actor)}${listing()}commit;`);
  const [listCancelled,listResult]=await Promise.all([cancelForList.done,listAfterCancel.done]);
  eq(listCancelled.status,0,listCancelled.stderr);eq(listResult.status,0,listResult.stderr);
  eq(parse(listResult.stdout).items.some(item=>item.work_id===retryWork),false,'waiting listing cannot expose cancelled work as staged');
  eq(await stock('RACE-RETRY'),'available:3');
  // Another explicitly assigned local manager can recover the original
  // operator's remaining work; no creator-only or shared-login dependency.
  await adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000002';`);
  const handoff=parse(await adapter.exec(`${identity('df100000-0000-4000-8000-000000000002')}${listing()}`));
  eq(handoff.items.some(item=>item.work_id===readWork),true,'authorized manager handoff can discover prior operator work');
  await adapter.exec(`update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000002';`);

  // Explicit local-only buyer/catalog fixture. Real checkout routine below.
  await adapter.exec(`insert into auth.users(id,email,email_confirmed_at) values('${buyer}','work-buyer@example.test',now());
    insert into public.profiles(id,email) values('${buyer}','work-buyer@example.test');
    insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) values('${owner}','standard','${actor}','Synthetic work races');
    insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled) values('${owner}','work-races','Synthetic work race portal',true);
    insert into public.customers(id,tenant_id,email) values('dfc00000-0000-4000-8000-000000000002','${owner}','work-buyer@example.test');
    insert into public.customer_addresses(id,tenant_id,customer_id,line1,city,region,postal_code,country)
      values('dfd00000-0000-4000-8000-000000000001','${owner}','dfc00000-0000-4000-8000-000000000002','100 Fictional Road','Reno','NV','89501','US');
    insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,currency,shipping_cents,tax_basis_points,fulfillment_location_id)
      values('${account}','${owner}','dfc00000-0000-4000-8000-000000000002','dfd00000-0000-4000-8000-000000000001','Synthetic approved buyer',true,'USD',0,0,'${location}');
    insert into public.bulk_buyer_members(account_id,user_id) values('${account}','${buyer}');
    update public.products set status='active',public_visible=true where id='df600000-0000-4000-8000-000000000001';
    update public.product_variants set status='active',public_visible=true where product_id='df600000-0000-4000-8000-000000000001';
    insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity)
      values('${account}','${owner}','${variant}','${refs['RACE-ORDER'].batch}',100,1,1,3),('${account}','${owner}','${variant}','${refs['RACE-NEW-HOLD'].batch}',100,1,1,3);`);
  const order=(name,n)=>`select public.submit_bulk_buyer_order('${key(n)}','${account}','[{"variant_id":"${variant}","batch_id":"${refs[name].batch}","quantity":1}]',100);`;
  const customer=adapter.spawnSql(`begin;${identity(buyer)}${order('RACE-ORDER',9)}${notice}commit;`);
  await customer.waitLock();const workAfterOrder=adapter.spawnSql(`begin;${identity(actor)}${stage('RACE-ORDER',10)}commit;`);
  const [m,n]=await Promise.all([customer.done,workAfterOrder.done]);
  eq(m.status,0,m.stderr);ne(n.status,0);match(n.stderr,/fulfillment_repack_source_changed/);eq(await stock('RACE-ORDER'),'available:2');eq(await workCount('RACE-ORDER'),'0');
  eq(await scalar(`select sum(quantity) from public.order_inventory_reservations where batch_id='${refs['RACE-ORDER'].batch}' and status='allocated';`),'1');
  const holdFirst=adapter.spawnSql(`begin;${identity(actor)}${stage('RACE-NEW-HOLD',11)}${notice}commit;`);
  await holdFirst.waitLock();const orderAfterHold=adapter.spawnSql(`begin;${identity(buyer)}${order('RACE-NEW-HOLD',12)}commit;`);
  const [o,p]=await Promise.all([holdFirst.done,orderAfterHold.done]);
  eq(o.status,0,o.stderr);ne(p.status,0);match(p.stderr,/bulk_buyer_stock_or_quantity_invalid/);eq(await stock('RACE-NEW-HOLD'),'held:3');
  eq(await scalar(`select count(*) from public.order_inventory_reservations where batch_id='${refs['RACE-NEW-HOLD'].batch}';`),'0');
  const heldWork=parse(o.stdout).work_id;
  const newerHold=adapter.spawnSql(`begin;select 1 from public.batches where id='${refs['RACE-NEW-HOLD'].batch}' for update;${notice}
    update public.batches set status='held' where id='${refs['RACE-NEW-HOLD'].batch}';commit;`);
  await newerHold.waitLock();const staleCancel=adapter.spawnSql(`begin;${identity(actor)}${cancel(heldWork,13)}commit;`);
  const [q,r]=await Promise.all([newerHold.done,staleCancel.done]);
  eq(q.status,0,q.stderr);ne(r.status,0);match(r.stderr,/fulfillment_repack_work_changed/);eq(await stock('RACE-NEW-HOLD'),'held:3');
  eq(await scalar(`select status from app_private.fulfillment_repack_work where id='${heldWork}';`),'staged');
  eq(await scalar(`select count(*) from public.fulfillment_stock_ledger where batch_id in ('${refs['RACE-RETRY'].batch}','${refs['RACE-INSERT'].batch}','${refs['RACE-NEW-HOLD'].batch}') and event_type<>'opening_balance';`),'0');
  eq(await scalar('select count(*) from app_private.fulfillment_package_repack_outputs;'),'0');
  eq(await scalar('select count(*) from public.payment_transactions;'),'0');
  console.log(`Concurrent repack work: retry/competing stages, exact-once untouched cancel, parent-lock child-insert protection, manager revocation, bounded listing/cancel/handoff recovery, real checkout versus durable hold and stale hold cancellation (${checks} assertions).`);
  return checks;
}
