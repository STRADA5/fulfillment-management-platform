import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export async function runProductPackRaces(adapter, here) {
  // This adapter belongs to a runner-created, temporary loopback-only database.
  await adapter.exec(readFileSync(join(here,'product-pack-identity.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
  const actor='dc100000-0000-4000-8000-000000000001',tenant='dc200000-0000-4000-8000-000000000001';
  await adapter.exec(`update public.fulfillment_client_entitlements set status='active' where client_tenant_id='${tenant}';`);
  const identity=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
  const request=n=>`dcf10000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const payload=family=>`jsonb_build_object('name','Concurrent product','slug',lower('${family}'),'family_code','${family}',
    'classification','cosmetic','requires_age_gate',false,'packs','[{"units_per_pack":1,"price_cents":100},{"units_per_pack":6,"price_cents":550},{"units_per_pack":10,"price_cents":900},{"units_per_pack":12,"price_cents":1000}]'::jsonb)`;
  const create=(family,n)=>`select public.create_fulfillment_product_draft('${tenant}',${payload(family)},'${request(n)}');`;
  const notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.5);`;
  const lock=key=>`select pg_advisory_xact_lock(hashtextextended('${key}',0));`;
  const first=adapter.spawnSql(`begin;${identity}${lock(actor+':'+request(101))}${notice}${create('RACE-RETRY',101)}commit;`);
  await first.waitLock();
  const retry=adapter.spawnSql(`begin;${identity}${create('RACE-RETRY',101)}commit;`);
  const [a,b]=await Promise.all([first.done,retry.done]);
  assert.equal(a.status,0,a.stderr);assert.equal(b.status,0,b.stderr);
  const result=output=>JSON.parse(output.split('\n').find(line=>line.startsWith('{')));
  assert.equal(result(a.stdout).product_id,result(b.stdout).product_id);
  assert.equal(result(a.stdout).replayed,false);assert.equal(result(b.stdout).replayed,true);
  assert.equal((await adapter.exec(`select count(*) from app_private.fulfillment_product_families where family_code='RACE-RETRY'`)).trim(),'1');
  assert.equal((await adapter.exec(`select count(*) from app_private.fulfillment_product_events where request_id='${request(101)}'`)).trim(),'1');
  const competing=adapter.spawnSql(`begin;${identity}${lock(tenant+':product-family:RACE-DUPLICATE')}${notice}${create('RACE-DUPLICATE',102)}commit;`);
  await competing.waitLock();
  const duplicate=adapter.spawnSql(`begin;${identity}${create('RACE-DUPLICATE',103)}commit;`);
  const [c,d]=await Promise.all([competing.done,duplicate.done]);
  assert.equal(c.status,0,c.stderr);assert.notEqual(d.status,0);assert.match(d.stderr,/fulfillment_product_family_exists/);
  assert.equal((await adapter.exec(`select count(*) from app_private.fulfillment_product_families where family_code='RACE-DUPLICATE'`)).trim(),'1');
  assert.equal((await adapter.exec(`select count(*) from public.products where slug='race-duplicate'`)).trim(),'1');
  assert.equal((await adapter.exec(`select count(*) from app_private.fulfillment_product_events where request_id in('${request(102)}','${request(103)}')`)).trim(),'1');
  assert.equal((await adapter.exec(`select count(*) from app_private.fulfillment_variant_packs vp join app_private.fulfillment_product_families f on f.product_id=vp.product_id where f.family_code='RACE-DUPLICATE'`)).trim(),'4');
  await assert.rejects(adapter.exec(`${identity}select public.create_fulfillment_product_draft('${tenant}',${payload('RACE-ALTERED')},'${request(101)}');`),/fulfillment_request_conflict/);
  assert.equal((await adapter.exec(`select count(*) from public.fulfillment_access_request_receipts where request_id in('${request(102)}','${request(103)}')`)).trim(),'1');
  console.log('Concurrent product drafts: same-request retries create once; duplicate families leave one product, four packs, one receipt and one immutable event (16 assertions).');
  return 16;
}
