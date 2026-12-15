import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export async function runCustomerRaces(adapter, here) {
  // Keep the already asserted synthetic fixture in this separate disposable DB.
  await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
  const tenant='cb200000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002';
  const batch='cb700000-0000-4000-8000-000000000001',second='cbf00000-0000-4000-8000-000000000001';
  const account=(await adapter.exec(`select id from public.bulk_buyer_accounts where tenant_id='${tenant}';`)).trim();
  await adapter.exec(`update public.tenants set status='active' where id='${tenant}';
    update public.fulfillment_provider_accounts set status='active';
    update public.batches set quantity_available=10 where id='${batch}';
    update public.fulfillment_stock_balances set quantity_on_hand=10 where location_id='cb400000-0000-4000-8000-000000000002';
    insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,currency,shipping_cents,tax_basis_points,pricing_tier,fulfillment_location_id)
      select '${second}',tenant_id,customer_id,address_id,'Second explicitly approved buyer',active,currency,shipping_cents,tax_basis_points,pricing_tier,fulfillment_location_id from public.bulk_buyer_accounts where id='${account}';
    insert into public.bulk_buyer_members(account_id,user_id) values('${second}','${buyer}');
    insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity,price_tiers)
      select '${second}',tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity,price_tiers from public.bulk_buyer_catalog where account_id='${account}';`);
  const identity=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${buyer}","role":"authenticated"}';`;
  const request=n=>`cbf10000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const submit=(accountId,quantity,n,notes='null')=>`${identity}select public.submit_bulk_buyer_order('${request(n)}','${accountId}',
    '[{"variant_id":"cb600000-0000-4000-8000-000000000001","batch_id":"${batch}","quantity":${quantity}}]',${quantity===8?1360:715},${notes});`;
  const notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.5);`;
  const first=adapter.spawnSql(`begin;select id from public.bulk_buyer_accounts where id='${account}' for update;
    select id from public.batches where id='${batch}' for update;${notice}${submit(account,8,101)}commit;`);
  await first.waitLock();
  const secondOrder=adapter.spawnSql(`begin;${submit(second,8,102)}commit;`);
  const [a,b]=await Promise.all([first.done,secondOrder.done]);
  assert.equal(a.status,0,a.stderr);assert.notEqual(b.status,0);assert.match(b.stderr,/bulk_buyer_stock_or_quantity_invalid/);
  assert.equal((await adapter.exec(`select quantity_available from public.batches where id='${batch}'`)).trim(),'2');
  assert.equal((await adapter.exec(`select quantity_on_hand from public.fulfillment_stock_balances where batch_id='${batch}' and custodian_provider_id is not null`)).trim(),'2');
  assert.equal((await adapter.exec(`select count(*) from public.bulk_buyer_orders where request_id in('${request(101)}','${request(102)}')`)).trim(),'1');
  const retryA=adapter.spawnSql(`begin;select id from public.bulk_buyer_accounts where id='${account}' for update;${notice}${submit(account,2,103)}commit;`);
  await retryA.waitLock();
  const retryB=adapter.spawnSql(`begin;${submit(account,2,103)}commit;`);
  const [c,d]=await Promise.all([retryA.done,retryB.done]);
  assert.equal(c.status,0,c.stderr);assert.equal(d.status,0,d.stderr);
  const result=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{')));
  assert.equal(result(c.stdout).order_id,result(d.stdout).order_id);
  assert.equal(result(c.stdout).replayed,false);assert.equal(result(d.stdout).replayed,true);
  assert.equal((await adapter.exec(`select quantity_available from public.batches where id='${batch}'`)).trim(),'0');
  assert.equal((await adapter.exec(`select quantity_on_hand from public.fulfillment_stock_balances where batch_id='${batch}' and custodian_provider_id is not null`)).trim(),'0');
  assert.equal((await adapter.exec(`select count(*) from public.bulk_buyer_orders where request_id='${request(103)}'`)).trim(),'1');
  assert.equal((await adapter.exec(`select count(*) from public.fulfillment_stock_ledger where request_id in('${request(101)}','${request(103)}')`)).trim(),'2');
  await assert.rejects(adapter.exec(submit(account,2,103,"'changed payload'")),/bulk_buyer_request_conflict/);
  console.log('Concurrent customer orders: competing accounts cannot oversell; retries allocate and create the canonical order once (16 assertions).');
  return 16;
}
