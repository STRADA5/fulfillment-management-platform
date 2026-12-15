import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// Native runner-owned temporary loopback clone only. No hosted URL accepted.
export async function runRepackReconciliationSaveRaces(adapter,here) {
  await adapter.exec(readFileSync(join(here,'repack-reconciliation.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
  const actor='df100000-0000-4000-8000-000000000001',other='df100000-0000-4000-8000-000000000002',buyer='df100000-0000-4000-8000-000000000003';
  const owner='df200000-0000-4000-8000-000000000001',location='df500000-0000-4000-8000-000000000001',account='dfe00000-0000-4000-8000-000000000001';
  const refs=JSON.parse((await adapter.exec(`select jsonb_object_agg(r.receiving_reference,jsonb_build_object('work',w.id,'batch',w.source_batch_id,
    'timestamp',b.updated_at,'balance_version',s.version)) from app_private.fulfillment_repack_work w
    join app_private.fulfillment_package_receipts r on r.id=w.source_receipt_id join public.batches b on b.id=w.source_batch_id
    join public.fulfillment_stock_balances s on s.batch_id=b.id where r.receiving_reference like 'RACE-%';`)).trim());
  const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
  const key=n=>`dff60000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.6);`;
  const review={counts:{1:4,6:1,10:2,12:0},all_contents_counted:true,identity_checked:true,lot_identity_checked:true,
    restrictions_acknowledged:true,inspection_reference:'RACE-RECOVERY-COUNT',notes:'Synthetic full source counted; outputs remain held'};
  const resolve=(name,n)=>`select public.reconcile_fulfillment_repack_work('${owner}',null,'${location}','${refs[name].work}',2,
    '${refs[name].timestamp}',${refs[name].balance_version},'${JSON.stringify(review)}','${key(n)}');`;
  const parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{')));
  const scalar=async sql=>(await adapter.exec(sql)).trim();
  const state=name=>scalar(`select w.status||':'||w.version||':'||w.requires_reconciliation||':'||b.status||':'||b.quantity_available
    from app_private.fulfillment_repack_work w join public.batches b on b.id=w.source_batch_id where w.id='${refs[name].work}';`);
  const race=async(holder,contender)=>{
    const first=adapter.spawnSql(`begin;${holder}commit;`);await first.waitLock();
    const second=adapter.spawnSql(`begin;${contender}commit;`);return Promise.all([first.done,second.done]);
  };
  let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},ne=(...a)=>{assert.notEqual(...a);checks++;},match=(...a)=>{assert.match(...a);checks++;};
  const [a,b]=await race(`${identity(actor)}select pg_advisory_xact_lock(hashtextextended('${actor}:${key(1)}',0));${notice}${resolve('RACE-SAME',1)}`,
    `${identity(actor)}${resolve('RACE-SAME',1)}`);
  eq(a.status,0,a.stderr);eq(b.status,0,b.stderr);eq(parse(a.stdout).conversion.repack_event_id,parse(b.stdout).conversion.repack_event_id);
  eq(parse(b.stdout).replayed,true);eq(await state('RACE-SAME'),'reconciled:3:false:held:0');
  eq(await scalar(`select count(*) from public.fulfillment_stock_ledger where event_type='package_repack_consume' and batch_id='${refs['RACE-SAME'].batch}';`),'1');
  const [c,d]=await race(`${identity(actor)}${resolve('RACE-COMPETE',2)}${notice}`,`${identity(actor)}${resolve('RACE-COMPETE',3)}`);
  eq(c.status,0,c.stderr);ne(d.status,0);match(d.stderr,/fulfillment_reconciliation_exception_required/);eq(await state('RACE-COMPETE'),'reconciled:3:false:held:0');
  const [e,f]=await race(`select 1 from public.batches where id='${refs['RACE-HOLD'].batch}' for update;${notice}
    update public.batches set status='held' where id='${refs['RACE-HOLD'].batch}';`,`${identity(actor)}${resolve('RACE-HOLD',4)}`);
  eq(e.status,0,e.stderr);ne(f.status,0);match(f.stderr,/fulfillment_repack_work_changed/);eq(await state('RACE-HOLD'),'staged:2:true:held:3');
  const [g,h]=await race(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key(5)}',0));${notice}
    update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000001';`,
    `${identity(actor)}${resolve('RACE-REVOKE',5)}`);
  eq(g.status,0,g.stderr);ne(h.status,0);match(h.stderr,/fulfillment_quality_manager_required/);eq(await state('RACE-REVOKE'),'staged:2:true:held:3');
  const deniedReplay=await adapter.spawnSql(`begin;${identity(actor)}${resolve('RACE-SAME',1)}commit;`).done;
  ne(deniedReplay.status,0);match(deniedReplay.stderr,/fulfillment_quality_manager_required/);
  await adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000001';`);
  const target='df700000-0000-4000-8000-000000000006';
  const [i,j]=await race(`select 1 from public.product_variants where id='${target}' for update;${notice}
    update public.product_variants set status='archived' where id='${target}';`,`${identity(actor)}${resolve('RACE-TARGET',6)}`);
  eq(i.status,0,i.stderr);ne(j.status,0);match(j.stderr,/fulfillment_reconciliation_output_pack_required/);eq(await state('RACE-TARGET'),'staged:2:true:held:3');
  await adapter.exec(`update public.product_variants set status='hidden' where id='${target}';
    update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000002';`);
  const handoff=parse(await adapter.exec(`${identity(other)}${resolve('RACE-HANDOFF',7)}`));
  eq(handoff.reconciliation_saved,true);eq(handoff.quality_released,false);
  eq(await scalar(`select created_by::text from app_private.fulfillment_repack_work where id='${refs['RACE-HANDOFF'].work}';`),actor);
  eq(await scalar(`select actor_user_id::text from app_private.fulfillment_repack_work_events where work_id='${refs['RACE-HANDOFF'].work}' and event_type='reconciled';`),other);
  // Explicit fictional buyer/catalog/pricing in this disposable clone only.
  await adapter.exec(`insert into auth.users(id,email,email_confirmed_at) values('${buyer}','recovery-buyer@example.test',now());
    insert into public.profiles(id,email) values('${buyer}','recovery-buyer@example.test');
    insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) values('${owner}','standard','${actor}','Synthetic recovery race');
    insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled) values('${owner}','recovery-races','Synthetic portal',true);
    insert into public.customers(id,tenant_id,email) values('dfc00000-0000-4000-8000-000000000002','${owner}','recovery-buyer@example.test');
    insert into public.customer_addresses(id,tenant_id,customer_id,line1,city,region,postal_code,country)
      values('dfd00000-0000-4000-8000-000000000001','${owner}','dfc00000-0000-4000-8000-000000000002','100 Fictional Road','Reno','NV','89501','US');
    insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,currency,shipping_cents,tax_basis_points,fulfillment_location_id)
      values('${account}','${owner}','dfc00000-0000-4000-8000-000000000002','dfd00000-0000-4000-8000-000000000001','Synthetic buyer',true,'USD',0,0,'${location}');
    insert into public.bulk_buyer_members(account_id,user_id) values('${account}','${buyer}');
    update public.products set status='active',public_visible=true where id='df600000-0000-4000-8000-000000000001';
    update public.product_variants set status='active',public_visible=true where product_id='df600000-0000-4000-8000-000000000001';
    insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity)
      values('${account}','${owner}','df700000-0000-4000-8000-000000000010','${refs['RACE-ORDER'].batch}',100,1,1,3);`);
  const order=`select public.submit_bulk_buyer_order('${key(10)}','${account}',
    '[{"variant_id":"df700000-0000-4000-8000-000000000010","batch_id":"${refs['RACE-ORDER'].batch}","quantity":1}]',100);`;
  const [k,l]=await race(`${identity(actor)}${resolve('RACE-ORDER',8)}${notice}`,`${identity(buyer)}${order}`);
  eq(k.status,0,k.stderr);ne(l.status,0);match(l.stderr,/bulk_buyer_stock_or_quantity_invalid/);eq(await state('RACE-ORDER'),'reconciled:3:false:held:0');
  const outputs=parse(k.stdout).conversion.outputs;eq(outputs.every(o=>o.status_at_repack==='held'&&o.quantity_available_at_repack===0),true);
  const single=outputs.find(o=>o.units_per_pack===1);
  await adapter.exec(`insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity)
    values('${account}','${owner}','${single.variant_id}','${single.batch_id}',100,1,1,4);`);
  const blocked=await adapter.spawnSql(`begin;${identity(buyer)}select public.submit_bulk_buyer_order('${key(11)}','${account}',
    '[{"variant_id":"${single.variant_id}","batch_id":"${single.batch_id}","quantity":1}]',100);commit;`).done;
  ne(blocked.status,0);match(blocked.stderr,/bulk_buyer_stock_or_quantity_invalid/);
  eq(await scalar(`select count(*) from public.order_inventory_reservations;`),'0');eq(await scalar(`select count(*) from public.payment_transactions;`),'0');
  console.log(`Conserved recovery saves: same-key once, competing saves, later hold/revocation/archive denial, historical replay, authorized handoff and actual checkout blocked during/after recovery (${checks} assertions).`);
  return checks;
}
