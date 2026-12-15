import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// Only a new native runner-owned disposable loopback database is supplied.
export async function runRepackReconciliationRaces(adapter,here) {
  await adapter.exec(readFileSync(join(here,'repack-reconciliation-preview.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
  const actor='df100000-0000-4000-8000-000000000001',owner='df200000-0000-4000-8000-000000000001',location='df500000-0000-4000-8000-000000000001';
  const refs=JSON.parse((await adapter.exec(`select jsonb_object_agg(r.receiving_reference,jsonb_build_object('work',w.id,'batch',w.source_batch_id))
    from app_private.fulfillment_repack_work w join app_private.fulfillment_package_receipts r on r.id=w.source_receipt_id where r.receiving_reference like 'RACE-%';`)).trim());
  const identity=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
  const notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.6);`;
  const preview=name=>`select public.preview_fulfillment_repack_reconciliation('${owner}',null,'${location}','${refs[name].work}',2,'{"1":4,"6":1,"10":2,"12":0}');`;
  const parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{')));
  const scalar=async sql=>(await adapter.exec(sql)).trim();
  const state=name=>scalar(`select w.status||':'||w.version||':'||w.requires_reconciliation||':'||b.status||':'||b.quantity_available
    from app_private.fulfillment_repack_work w join public.batches b on b.id=w.source_batch_id where w.id='${refs[name].work}';`);
  const race=async(holder,contender)=>{
    const first=adapter.spawnSql(`begin;${holder}commit;`);await first.waitLock();
    const second=adapter.spawnSql(`begin;${contender}commit;`);return Promise.all([first.done,second.done]);
  };
  const demote=`update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000001';`;
  const restore=()=>adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000001';`);
  let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},ne=(...a)=>{assert.notEqual(...a);checks++;},match=(...a)=>{assert.match(...a);checks++;};
  const baseline=await scalar(`select (select count(*) from public.fulfillment_access_request_receipts)||':'||
    (select count(*) from app_private.fulfillment_repack_work_events)||':'||(select count(*) from public.fulfillment_stock_ledger)||':'||
    (select count(*) from app_private.fulfillment_package_repack_outputs);`);
  const [a,b]=await race(`select 1 from public.batches where id='${refs['RACE-RECALL'].batch}' for update;${notice}
    update public.batches set status='recalled' where id='${refs['RACE-RECALL'].batch}';`,`${identity}${preview('RACE-RECALL')}`);
  eq(a.status,0,a.stderr);eq(b.status,0,b.stderr);eq(parse(b.stdout).required_hold_status,'recalled');
  eq(parse(b.stdout).source.current_status,'recalled');eq(parse(b.stdout).proposed_outputs.every(o=>o.required_hold_status==='recalled'&&o.quantity_available===0),true);
  eq(await state('RACE-RECALL'),'staged:2:true:recalled:3');
  const [c,d]=await race(`select 1 from public.batches where id='${refs['RACE-MANAGER'].batch}' for update;${notice}${demote}`,`${identity}${preview('RACE-MANAGER')}`);
  eq(c.status,0,c.stderr);ne(d.status,0);match(d.stderr,/fulfillment_quality_manager_required/);eq(await state('RACE-MANAGER'),'staged:2:true:held:3');await restore();
  const [e,f]=await race(`select 1 from app_private.fulfillment_repack_work where id='${refs['RACE-WORK'].work}' for update;${notice}${demote}`,`${identity}${preview('RACE-WORK')}`);
  eq(e.status,0,e.stderr);ne(f.status,0);match(f.stderr,/fulfillment_quality_manager_required/);await restore();
  const [g,h]=await race(`select 1 from public.fulfillment_stock_balances where batch_id='${refs['RACE-BALANCE'].batch}' for update;${notice}${demote}`,`${identity}${preview('RACE-BALANCE')}`);
  eq(g.status,0,g.stderr);ne(h.status,0);match(h.stderr,/fulfillment_quality_manager_required/);await restore();
  const target='df700000-0000-4000-8000-000000000006';
  const [i,j]=await race(`select 1 from public.product_variants where id='${target}' for update;${notice}
    update public.product_variants set status='archived' where id='${target}';`,`${identity}${preview('RACE-TARGET')}`);
  eq(i.status,0,i.stderr);ne(j.status,0);match(j.stderr,/fulfillment_reconciliation_output_pack_required/);eq(await state('RACE-TARGET'),'staged:2:true:held:3');
  await adapter.exec(`update public.product_variants set status='hidden' where id='${target}';`);
  const [k,l]=await race(`select 1 from public.product_variants where id='${target}' for update;${notice}${demote}`,`${identity}${preview('RACE-VARIANT')}`);
  eq(k.status,0,k.stderr);ne(l.status,0);match(l.stderr,/fulfillment_quality_manager_required/);await restore();
  const [m,n]=await race(`${identity}${preview('RACE-READ')}${notice}`,`${identity}${preview('RACE-READ')}`);
  eq(m.status,0,m.stderr);eq(n.status,0,n.stderr);eq(parse(m.stdout).source.batch_id,parse(n.stdout).source.batch_id);
  eq(parse(m.stdout).reconciliation_saved,false);eq(parse(n.stdout).inventory_changed,false);eq(await state('RACE-READ'),'staged:2:true:held:3');
  eq(await scalar(`select (select count(*) from public.fulfillment_access_request_receipts)||':'||
    (select count(*) from app_private.fulfillment_repack_work_events)||':'||(select count(*) from public.fulfillment_stock_ledger)||':'||
    (select count(*) from app_private.fulfillment_package_repack_outputs);`),baseline,'no preview creates mutation receipts, audits, stock deductions or output genealogy');
  eq(await scalar(`select count(*) from public.order_inventory_reservations;`),'0');
  eq(await scalar(`select count(*) from public.payment_transactions;`),'0');
  console.log(`Read-only recovery review: recall after wait, manager revocation at batch/balance/work/variant waits, archived target and concurrent repeat reads (${checks} assertions).`);
  return checks;
}
