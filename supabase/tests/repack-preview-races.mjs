import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// Called only with the native runner's new disposable loopback database.
export async function runRepackPreviewRaces(adapter,here) {
  await adapter.exec(readFileSync(join(here,'repack-preview.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
  const actor='df100000-0000-4000-8000-000000000001',owner='df200000-0000-4000-8000-000000000001',location='df500000-0000-4000-8000-000000000001';
  const batches=JSON.parse((await adapter.exec(`select jsonb_object_agg(receiving_reference,batch_id) from app_private.fulfillment_package_receipts where receiving_reference like 'RACE-%';`)).trim());
  const identity=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
  const notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.6);`;
  const preview=name=>`select public.preview_fulfillment_package_repack('${owner}',null,'${location}','${batches[name]}',1,6);`;
  let assertions=0;
  async function blocked(name,lock,mutation,message) {
    const holder=adapter.spawnSql(`begin;${lock}${notice}${mutation}commit;`);
    await holder.waitLock();
    const reader=adapter.spawnSql(`begin;${identity}${preview(name)}commit;`);
    const [a,b]=await Promise.all([holder.done,reader.done]);
    assert.equal(a.status,0,a.stderr);assertions++;
    assert.notEqual(b.status,0,'waiting preview must not return old eligible state');assertions++;
    assert.match(b.stderr,new RegExp(message));assertions++;
  }
  await blocked('RACE-HOLD',`select 1 from public.batches where id='${batches['RACE-HOLD']}' for update;`,
    `update public.batches set status='held' where id='${batches['RACE-HOLD']}';`,'fulfillment_repack_source_unavailable');
  await blocked('RACE-BALANCE',`select 1 from public.fulfillment_stock_balances where batch_id='${batches['RACE-BALANCE']}' for update;`,
    `update public.fulfillment_stock_balances set quantity_on_hand=0,version=version+1 where batch_id='${batches['RACE-BALANCE']}';`,'fulfillment_repack_insufficient_source');
  await blocked('RACE-REVOKE',`select 1 from public.batches where id='${batches['RACE-REVOKE']}' for update;`,
    `update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000001';`,'fulfillment_quality_manager_required');
  await adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000001';`);
  await blocked('RACE-TARGET',`select 1 from public.product_variants where id='df700000-0000-4000-8000-000000000006' for update;`,
    `update public.product_variants set status='archived' where id='df700000-0000-4000-8000-000000000006';`,'fulfillment_repack_target_pack_required');
  assert.equal((await adapter.exec(`select count(*) from public.fulfillment_stock_ledger where batch_id in
    ('${batches['RACE-HOLD']}','${batches['RACE-BALANCE']}','${batches['RACE-REVOKE']}','${batches['RACE-TARGET']}');`)).trim(),'4');assertions++;
  assert.equal((await adapter.exec(`select count(*) from app_private.fulfillment_package_receipts where receiving_reference like 'RACE-%';`)).trim(),'4');assertions++;
  console.log(`Concurrent repack previews: changed hold/balance, manager revocation and archived output after lock waits deny stale eligibility; previews create no output/ledger (${assertions} assertions).`);
  return assertions;
}
