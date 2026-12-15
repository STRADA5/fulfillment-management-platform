import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// The native runner supplies only its own disposable loopback clone.
export async function runRepackParentSafetyRaces(adapter,here) {
  await adapter.exec(readFileSync(join(here,'repack-parent-safety.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
  const actor='df100000-0000-4000-8000-000000000001',owner='df200000-0000-4000-8000-000000000001',location='df500000-0000-4000-8000-000000000001';
  const refs=JSON.parse((await adapter.exec(`select jsonb_object_agg(r.receiving_reference,jsonb_build_object('parent',e.source_batch_id,'output',o.batch_id))
    from app_private.fulfillment_package_repack_events e join app_private.fulfillment_package_receipts r on r.id=e.source_receipt_id
    join app_private.fulfillment_package_repack_outputs o on o.event_id=e.id and o.units_per_pack=1 where r.receiving_reference like 'RACE-%';`)).trim());
  const identity=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
  const read=name=>`select public.read_fulfillment_repack_output_quality('${owner}',null,'${location}','${refs[name].output}');`;
  const notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.6);`;
  const parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{')));
  const scalar=async sql=>(await adapter.exec(sql)).trim();
  const race=async(holder,contender)=>{const first=adapter.spawnSql(`begin;${holder}commit;`);await first.waitLock();
    const second=adapter.spawnSql(`begin;${contender}commit;`);return Promise.all([first.done,second.done]);};
  let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},ne=(...a)=>{assert.notEqual(...a);checks++;},match=(...a)=>{assert.match(...a);checks++;};
  const [a,b]=await race(`update public.batches set status='recalled' where id='${refs['RACE-PARENT'].parent}';${notice}`,`${identity}${read('RACE-PARENT')}`);
  eq(a.status,0,a.stderr);eq(b.status,0,b.stderr);eq(parse(b.stdout).parent.current_status,'recalled');
  eq(parse(b.stdout).parent.current_safety_generation,2);eq(parse(b.stdout).parent.generation_at_conversion,1);
  eq(parse(b.stdout).blockers.includes('parent_safety_changed_since_conversion'),true);eq(parse(b.stdout).quality_release_supported,false);
  const demote=`update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000001';`;
  const restore=()=>adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000001';`);
  const [c,d]=await race(`select 1 from public.batches where id='${refs['RACE-MANAGER'].parent}' for update;${notice}${demote}`,`${identity}${read('RACE-MANAGER')}`);
  eq(c.status,0,c.stderr);ne(d.status,0);match(d.stderr,/fulfillment_quality_manager_required/);await restore();
  const [e,f]=await race(`select 1 from public.batches where id='${refs['RACE-OUTPUT'].output}' for update;${notice}${demote}`,`${identity}${read('RACE-OUTPUT')}`);
  eq(e.status,0,e.stderr);ne(f.status,0);match(f.stderr,/fulfillment_quality_manager_required/);await restore();
  const [g,h]=await race(`update public.batches set status='held' where id='${refs['RACE-RENEW'].parent}';${notice}`,
    `update public.batches set status='held' where id='${refs['RACE-RENEW'].parent}';`);
  eq(g.status,0,g.stderr);eq(h.status,0,h.stderr);
  eq(await scalar(`select string_agg(generation::text,',' order by generation) from app_private.fulfillment_repack_parent_safety_events where batch_id='${refs['RACE-RENEW'].parent}';`),'1,2,3');
  const renewed=parse(await adapter.exec(`${identity}${read('RACE-RENEW')}`));eq(renewed.parent.current_safety_generation,3);
  eq(renewed.blockers.includes('parent_safety_changed_since_conversion'),true);
  eq(await scalar(`select count(*) from public.fulfillment_stock_balances b join app_private.fulfillment_package_repack_outputs o on o.batch_id=b.batch_id;`),'0');
  eq(await scalar(`select count(*) from public.order_inventory_reservations;`),'0');eq(await scalar(`select count(*) from public.payment_transactions;`),'0');
  console.log(`Produced-lot safety reads: committed recall after wait, revoked manager at parent/output waits and serialized same-status safety generations (${checks} assertions).`);
  return checks;
}
