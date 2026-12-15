import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

export async function runPackageQualityRaces(adapter,here) {
  // Only the native runner's new, temporary loopback database is accepted.
  await adapter.exec(readFileSync(join(here,'package-quality.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
  const actor='de100000-0000-4000-8000-000000000001',owner='de200000-0000-4000-8000-000000000001',location='de500000-0000-4000-8000-000000000001';
  const refs=JSON.parse((await adapter.exec(`select jsonb_object_agg(r.receiving_reference,jsonb_build_object('receipt',r.id,'batch',b.id,'updated',b.updated_at))
    from app_private.fulfillment_package_receipts r join public.batches b on b.id=r.batch_id where r.receiving_reference like 'RACE-%';`)).trim());
  const identity=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
  const key=n=>`def10000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const review=(name,n,decision='release')=>{const ref=refs[name];return `select public.review_fulfillment_package_quality('${owner}',null,'${location}','${ref.receipt}','${ref.updated}',
    '{"decision":"${decision}","inspection_reference":"CONCURRENT-REVIEW","review_notes":"Synthetic concurrency review","package_count":3,"identity_checked":true,"condition_checked":true,"expiry_checked":true}','${key(n)}');`;};
  const notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.5);`;
  const lock=n=>`select pg_advisory_xact_lock(hashtextextended('${actor}:${key(n)}',0));`;
  const parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{')));
  const count=(table,condition)=>adapter.exec(`select count(*) from ${table} where ${condition}`);
  const first=adapter.spawnSql(`begin;${identity}${lock(1)}${notice}${review('RACE-RETRY',1)}commit;`);
  await first.waitLock();const retry=adapter.spawnSql(`begin;${identity}${review('RACE-RETRY',1)}commit;`);
  const [a,b]=await Promise.all([first.done,retry.done]);
  assert.equal(a.status,0,a.stderr);assert.equal(b.status,0,b.stderr);
  assert.equal(parse(a.stdout).quality_event_id,parse(b.stdout).quality_event_id);
  assert.equal(parse(a.stdout).replayed,false);assert.equal(parse(b.stdout).replayed,true);
  assert.equal((await count('app_private.fulfillment_package_quality_events',`receipt_id='${refs['RACE-RETRY'].receipt}'`)).trim(),'1');
  assert.equal((await count('public.fulfillment_stock_ledger',`batch_id='${refs['RACE-RETRY'].batch}'`)).trim(),'1');
  const winner=adapter.spawnSql(`begin;${identity}${review('RACE-CHOICE',2)}${notice}commit;`);
  await winner.waitLock();const hold=adapter.spawnSql(`begin;${identity}${review('RACE-CHOICE',3,'hold')}commit;`);
  const [c,d]=await Promise.all([winner.done,hold.done]);
  assert.equal(c.status,0,c.stderr);assert.notEqual(d.status,0);assert.match(d.stderr,/fulfillment_quality_already_reviewed/);
  assert.equal((await adapter.exec(`select status||':'||quantity_available from public.batches where id='${refs['RACE-CHOICE'].batch}'`)).trim(),'available:3');
  assert.equal((await count('app_private.fulfillment_package_quality_events',`receipt_id='${refs['RACE-CHOICE'].receipt}'`)).trim(),'1');
  // The older initializer must see the committed opening and refuse a second
  // projection, even when it started while the quality transaction was open.
  const opening=adapter.spawnSql(`begin;${identity}${review('RACE-INIT',4)}${notice}commit;`);
  await opening.waitLock();
  const init=adapter.spawnSql(`begin;${identity}select public.initialize_fulfillment_batch_stock('${owner}',null,'${location}','${refs['RACE-INIT'].batch}','${key(5)}');commit;`);
  const [e,f]=await Promise.all([opening.done,init.done]);
  assert.equal(e.status,0,e.stderr);assert.notEqual(f.status,0);assert.match(f.stderr,/fulfillment_batch_stock_initialized_or_empty/);
  assert.equal((await adapter.exec(`select quantity_on_hand from public.fulfillment_stock_balances where batch_id='${refs['RACE-INIT'].batch}'`)).trim(),'3');
  assert.equal((await count('public.fulfillment_stock_ledger',`batch_id='${refs['RACE-INIT'].batch}'`)).trim(),'1');
  const revoke=adapter.spawnSql(`begin;${lock(6)}${notice}update public.fulfillment_location_assignments set role='receiver'
    where client_membership_id='de300000-0000-4000-8000-000000000001';commit;`);
  await revoke.waitLock();const waiting=adapter.spawnSql(`begin;${identity}${review('RACE-REVOKED',6)}commit;`);
  const [g,h]=await Promise.all([revoke.done,waiting.done]);
  assert.equal(g.status,0,g.stderr);assert.notEqual(h.status,0);assert.match(h.stderr,/fulfillment_quality_manager_required/);
  assert.equal((await count('app_private.fulfillment_package_quality_events',`receipt_id='${refs['RACE-REVOKED'].receipt}'`)).trim(),'0');
  assert.equal((await count('public.fulfillment_stock_ledger',`batch_id='${refs['RACE-REVOKED'].batch}'`)).trim(),'0');
  assert.equal((await count('public.fulfillment_access_request_receipts',`request_id='${key(6)}'`)).trim(),'0');
  await adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='de300000-0000-4000-8000-000000000001';`);
  const readRevoke=adapter.spawnSql(`begin;select 1 from public.batches where id='${refs['RACE-REVOKED'].batch}' for update;${notice}
    update public.fulfillment_location_assignments set role='receiver' where client_membership_id='de300000-0000-4000-8000-000000000001';commit;`);
  await readRevoke.waitLock();
  const read=adapter.spawnSql(`begin;${identity}select public.read_fulfillment_package_quality('${owner}',null,'${location}','${refs['RACE-REVOKED'].receipt}');commit;`);
  const [i,j]=await Promise.all([readRevoke.done,read.done]);
  assert.equal(i.status,0,i.stderr);assert.notEqual(j.status,0);assert.match(j.stderr,/fulfillment_quality_manager_required/);
  console.log('Concurrent quality review: retry opens once; competing decisions choose one; legacy initialization cannot duplicate stock; manager demotion during request/read lock waits denies access (26 assertions).');
  return 26;
}
