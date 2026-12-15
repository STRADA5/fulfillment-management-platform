import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// Only the native runner's new disposable loopback clone is supplied here.
export async function runRepackWorkExceptionRaces(adapter,here) {
  await adapter.exec(readFileSync(join(here,'repack-work-exception.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
  const actor='df100000-0000-4000-8000-000000000001',other='df100000-0000-4000-8000-000000000002',buyer='df100000-0000-4000-8000-000000000003';
  const owner='df200000-0000-4000-8000-000000000001',location='df500000-0000-4000-8000-000000000001';
  const variant='df700000-0000-4000-8000-000000000010',account='dfe00000-0000-4000-8000-000000000001';
  const refs=JSON.parse((await adapter.exec(`select jsonb_object_agg(r.receiving_reference,jsonb_build_object('work',w.id,'batch',w.source_batch_id,'plan',w.plan_at_stage))
    from app_private.fulfillment_repack_work w join app_private.fulfillment_package_receipts r on r.id=w.source_receipt_id where r.receiving_reference like 'RACE-%';`)).trim());
  const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
  const key=n=>`dff40000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.6);`;
  const report=(name,n)=>`select public.report_fulfillment_repack_work_exception('${owner}',null,'${location}','${refs[name].work}',1,
    '{"reason":"interrupted","physical_work_started":true,"incident_reference":"CONCURRENT-INCIDENT","notes":"Synthetic interrupted work; no stock resolution approved"}','${key(n)}');`;
  const cancel=(name,n,version=1)=>`select public.cancel_untouched_fulfillment_repack_work('${owner}',null,'${location}','${refs[name].work}',${version},
    '{"source_packages_counted":3,"goods_untouched":true,"identity_checked":true,"condition_checked":true,"inspection_reference":"CONCURRENT-CANCEL","notes":"Synthetic original packages counted"}','${key(n)}');`;
  const complete=(name,n,version=1)=>`select public.complete_fulfillment_repack_work('${owner}',null,'${location}','${refs[name].work}',${version},
    '${JSON.stringify({remaining_source_packages_counted:2,outputs_counted:refs[name].plan.outputs.map(o=>({variant_id:o.variant_id,package_count:o.package_count})),
      physically_repacked:true,remaining_packages_untouched:true,identity_checked:true,condition_checked:true,expiry_checked:true,
      inspection_reference:'CONCURRENT-COMPLETE',notes:'Synthetic counted outputs and untouched source'})}','${key(n)}');`;
  const detail=name=>`select public.read_fulfillment_repack_work('${owner}',null,'${location}','${refs[name].work}');`;
  const listing=`select public.list_fulfillment_repack_work('${owner}',null,'${location}');`;
  const parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{')));
  const scalar=async sql=>(await adapter.exec(sql)).trim();
  const state=name=>scalar(`select status||':'||version||':'||requires_reconciliation from app_private.fulfillment_repack_work where id='${refs[name].work}';`);
  const stock=name=>scalar(`select status||':'||quantity_available from public.batches where id='${refs[name].batch}';`);
  const race=async (holder,contender)=>{
    const first=adapter.spawnSql(`begin;${holder}commit;`);await first.waitLock();
    const second=adapter.spawnSql(`begin;${contender}commit;`);return Promise.all([first.done,second.done]);
  };
  let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},ne=(...a)=>{assert.notEqual(...a);checks++;},match=(...a)=>{assert.match(...a);checks++;};
  const [a,b]=await race(`${identity(actor)}select pg_advisory_xact_lock(hashtextextended('${actor}:${key(1)}',0));${notice}${report('RACE-RETRY',1)}`,
    `${identity(actor)}${report('RACE-RETRY',1)}`);
  eq(a.status,0,a.stderr);eq(b.status,0,b.stderr);eq(parse(a.stdout).exception_event_id,parse(b.stdout).exception_event_id);eq(parse(b.stdout).replayed,true);
  eq(await state('RACE-RETRY'),'staged:2:true');eq(await stock('RACE-RETRY'),'held:3');
  eq(await scalar(`select count(*) from app_private.fulfillment_repack_work_events where work_id='${refs['RACE-RETRY'].work}';`),'2');
  const [c,d]=await race(`${identity(actor)}${report('RACE-READ',2)}${notice}`,`${identity(actor)}${report('RACE-READ',3)}`);
  eq(c.status,0,c.stderr);ne(d.status,0);match(d.stderr,/fulfillment_repack_work_exception_exists/);eq(await state('RACE-READ'),'staged:2:true');
  const [e,f]=await race(`${identity(actor)}${report('RACE-REPORT-COMPLETE',4)}${notice}`,`${identity(actor)}${complete('RACE-REPORT-COMPLETE',5,2)}`);
  eq(e.status,0,e.stderr);ne(f.status,0);match(f.stderr,/fulfillment_repack_work_reconciliation_required/);eq(await stock('RACE-REPORT-COMPLETE'),'held:3');
  const [g,h]=await race(`${identity(actor)}${report('RACE-REPORT-CANCEL',6)}${notice}`,`${identity(actor)}${cancel('RACE-REPORT-CANCEL',7,2)}`);
  eq(g.status,0,g.stderr);ne(h.status,0);match(h.stderr,/fulfillment_repack_work_reconciliation_required/);eq(await stock('RACE-REPORT-CANCEL'),'held:3');
  const [i,j]=await race(`${identity(actor)}${complete('RACE-COMPLETE-FIRST',8)}${notice}`,`${identity(actor)}${report('RACE-COMPLETE-FIRST',9)}`);
  eq(i.status,0,i.stderr);ne(j.status,0);match(j.stderr,/fulfillment_repack_work_not_staged/);eq(await state('RACE-COMPLETE-FIRST'),'completed:2:false');eq(await stock('RACE-COMPLETE-FIRST'),'available:2');
  const [k,l]=await race(`${identity(actor)}${cancel('RACE-CANCEL-FIRST',10)}${notice}`,`${identity(actor)}${report('RACE-CANCEL-FIRST',11)}`);
  eq(k.status,0,k.stderr);ne(l.status,0);match(l.stderr,/fulfillment_repack_work_not_staged/);eq(await state('RACE-CANCEL-FIRST'),'cancelled:2:false');eq(await stock('RACE-CANCEL-FIRST'),'available:3');
  const [m,n]=await race(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key(12)}',0));${notice}
    update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000001';`,
    `${identity(actor)}${report('RACE-REVOKE',12)}`);
  eq(m.status,0,m.stderr);ne(n.status,0);match(n.stderr,/fulfillment_quality_manager_required/);eq(await state('RACE-REVOKE'),'staged:1:false');
  const deniedReplay=await adapter.spawnSql(`begin;${identity(actor)}${report('RACE-RETRY',1)}commit;`).done;
  ne(deniedReplay.status,0);match(deniedReplay.stderr,/fulfillment_quality_manager_required/);
  await adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000001';`);
  const [o,p]=await race(`select 1 from public.batches where id='${refs['RACE-RECALL'].batch}' for update;${notice}
    update public.batches set status='recalled' where id='${refs['RACE-RECALL'].batch}';`,`${identity(actor)}${report('RACE-RECALL',13)}`);
  eq(o.status,0,o.stderr);eq(p.status,0,p.stderr);eq(parse(p.stdout).recorded_batch_status_at_report,'recalled');eq(await stock('RACE-RECALL'),'recalled:3');
  const [q,r]=await race(`${identity(actor)}${report('RACE-LIST',14)}${notice}`,`${identity(actor)}${listing}`);
  eq(q.status,0,q.stderr);eq(r.status,0,r.stderr);
  eq(parse(r.stdout).items.find(row=>row.work_id===refs['RACE-LIST'].work)?.requires_reconciliation,true,'waiting list must show the committed incident flag');
  const [s,t]=await race(`select 1 from public.batches where id='${refs['RACE-READ'].batch}' for update;${notice}
    update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000001';`,`${identity(actor)}${detail('RACE-READ')}`);
  eq(s.status,0,s.stderr);ne(t.status,0);match(t.stderr,/fulfillment_quality_manager_required/);
  await adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000001';`);
  const [u,v]=await race(`select 1 from app_private.fulfillment_repack_work where id='${refs['RACE-LIST'].work}' for update;${notice}
    update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000001';`,`${identity(actor)}${listing}`);
  eq(u.status,0,u.stderr);ne(v.status,0);match(v.stderr,/fulfillment_quality_manager_required/);
  await adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id in ('df300000-0000-4000-8000-000000000001','df300000-0000-4000-8000-000000000002');`);
  const handoff=parse(await adapter.exec(`${identity(other)}${detail('RACE-READ')}`));
  eq(handoff.requires_reconciliation,true);eq(handoff.events[1].actor_user_id,actor);
  const handoffCancel=await adapter.spawnSql(`begin;${identity(other)}${cancel('RACE-READ',15,2)}commit;`).done;
  ne(handoffCancel.status,0);match(handoffCancel.stderr,/fulfillment_repack_work_reconciliation_required/);
  // Explicit fictional buyer/catalog/pricing only in this disposable clone.
  await adapter.exec(`insert into auth.users(id,email,email_confirmed_at) values('${buyer}','exception-buyer@example.test',now());
    insert into public.profiles(id,email) values('${buyer}','exception-buyer@example.test');
    insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) values('${owner}','standard','${actor}','Synthetic exception race');
    insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled) values('${owner}','exception-races','Synthetic portal',true);
    insert into public.customers(id,tenant_id,email) values('dfc00000-0000-4000-8000-000000000002','${owner}','exception-buyer@example.test');
    insert into public.customer_addresses(id,tenant_id,customer_id,line1,city,region,postal_code,country)
      values('dfd00000-0000-4000-8000-000000000001','${owner}','dfc00000-0000-4000-8000-000000000002','100 Fictional Road','Reno','NV','89501','US');
    insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,currency,shipping_cents,tax_basis_points,fulfillment_location_id)
      values('${account}','${owner}','dfc00000-0000-4000-8000-000000000002','dfd00000-0000-4000-8000-000000000001','Synthetic buyer',true,'USD',0,0,'${location}');
    insert into public.bulk_buyer_members(account_id,user_id) values('${account}','${buyer}');
    update public.products set status='active',public_visible=true where id='df600000-0000-4000-8000-000000000001';
    update public.product_variants set status='active',public_visible=true where product_id='df600000-0000-4000-8000-000000000001';
    insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity)
      values('${account}','${owner}','${variant}','${refs['RACE-ORDER'].batch}',100,1,1,3);`);
  const order=`select public.submit_bulk_buyer_order('${key(17)}','${account}','[{"variant_id":"${variant}","batch_id":"${refs['RACE-ORDER'].batch}","quantity":1}]',100);`;
  const [w,x]=await race(`${identity(actor)}${report('RACE-ORDER',16)}${notice}`,`${identity(buyer)}${order}`);
  eq(w.status,0,w.stderr);ne(x.status,0);match(x.stderr,/bulk_buyer_stock_or_quantity_invalid/);
  const after=await adapter.spawnSql(`begin;${identity(buyer)}${order}commit;`).done;
  ne(after.status,0);match(after.stderr,/bulk_buyer_stock_or_quantity_invalid/);eq(await stock('RACE-ORDER'),'held:3');
  eq(await scalar(`select count(*) from public.order_inventory_reservations where batch_id='${refs['RACE-ORDER'].batch}';`),'0');
  eq(await scalar(`select count(*) from public.fulfillment_stock_ledger l join app_private.fulfillment_repack_work w on w.source_batch_id=l.batch_id
    where w.requires_reconciliation and l.event_type<>'opening_balance';`),'0');
  eq(await scalar('select count(*) from public.payment_transactions;'),'0');
  console.log(`Concurrent work exceptions: same-key/competing reports, fresh-version completion/cancel blocked, terminal winners, recall preservation, revoked report/replay/read/list, handoff and actual checkout denial (${checks} assertions).`);
  return checks;
}
