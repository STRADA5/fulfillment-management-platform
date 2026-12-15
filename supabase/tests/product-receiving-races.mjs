import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export async function runProductReceivingRaces(adapter,here) {
  // Only a runner-created disposable loopback database can supply this adapter.
  await adapter.exec(readFileSync(join(here,'product-pack-receiving.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
  const actor='dd100000-0000-4000-8000-000000000001',owner='dd200000-0000-4000-8000-000000000001';
  const location='dd500000-0000-4000-8000-000000000001';
  const identity=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
  const request=n=>`ddf10000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const receive=(reference,n)=>`select public.receive_fulfillment_product_packages('${owner}',null,'${location}',
    jsonb_build_object('variant_id','dd700000-0000-4000-8000-000000000010','receiving_reference','${reference}',
      'supplier_lot_number','RACE-LOT','package_count',2,'manufactured_at',null,'expires_at',null),'${request(n)}');`;
  const lock=key=>`select pg_advisory_xact_lock(hashtextextended('${key}',0));`;
  const notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.5);`;
  const first=adapter.spawnSql(`begin;${identity}${lock(actor+':'+request(1))}${notice}${receive('RACE-SAME',1)}commit;`);
  await first.waitLock();
  const retry=adapter.spawnSql(`begin;${identity}${receive('RACE-SAME',1)}commit;`);
  const [a,b]=await Promise.all([first.done,retry.done]);
  assert.equal(a.status,0,a.stderr);assert.equal(b.status,0,b.stderr);
  const result=output=>JSON.parse(output.split('\n').find(line=>line.startsWith('{')));
  assert.equal(result(a.stdout).batch_id,result(b.stdout).batch_id);
  assert.equal(result(a.stdout).replayed,false);assert.equal(result(b.stdout).replayed,true);
  assert.equal((await adapter.exec(`select count(*) from app_private.fulfillment_package_receipts where receiving_reference='RACE-SAME'`)).trim(),'1');
  assert.equal((await adapter.exec(`select quantity_received||':'||quantity_available||':'||status from public.batches where id='${result(a.stdout).batch_id}'`)).trim(),'2:0:quarantined');
  const competing=adapter.spawnSql(`begin;${identity}${lock(owner+':package-receipt:RACE-DUPLICATE')}${notice}${receive('RACE-DUPLICATE',2)}commit;`);
  await competing.waitLock();
  const duplicate=adapter.spawnSql(`begin;${identity}${receive('RACE-DUPLICATE',3)}commit;`);
  const [c,d]=await Promise.all([competing.done,duplicate.done]);
  assert.equal(c.status,0,c.stderr);assert.notEqual(d.status,0);assert.match(d.stderr,/fulfillment_receiving_reference_exists/);
  assert.equal((await adapter.exec(`select count(*) from app_private.fulfillment_package_receipts where receiving_reference='RACE-DUPLICATE'`)).trim(),'1');
  assert.equal((await adapter.exec(`select count(*) from public.fulfillment_access_request_receipts where request_id in('${request(2)}','${request(3)}')`)).trim(),'1');
  // A permission revoked while a save is blocked at the global request lock
  // must be rechecked after that wait. No saved receipt can bypass revocation.
  const revoke=adapter.spawnSql(`begin;${lock(actor+':'+request(4))}${notice}
    update public.fulfillment_location_assignments set status='disabled' where location_id='${location}';commit;`);
  await revoke.waitLock();
  const waiting=adapter.spawnSql(`begin;${identity}${receive('RACE-REVOKED',4)}commit;`);
  const [e,f]=await Promise.all([revoke.done,waiting.done]);
  assert.equal(e.status,0,e.stderr);assert.notEqual(f.status,0);assert.match(f.stderr,/fulfillment_receiving_location_required/);
  assert.equal((await adapter.exec(`select count(*) from app_private.fulfillment_package_receipts where receiving_reference='RACE-REVOKED'`)).trim(),'0');
  assert.equal((await adapter.exec(`select count(*) from public.fulfillment_stock_ledger`)).trim(),'0');
  assert.equal((await adapter.exec(`select count(*) from public.order_inventory_reservations`)).trim(),'0');
  console.log('Concurrent receiving: same-key retry creates once; competing delivery references create one quarantined receipt; revocation during request-lock wait denies save (18 assertions).');
  return 18;
}
