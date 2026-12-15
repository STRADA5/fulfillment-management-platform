import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// Only called with a fresh native runner loopback clone. Real SQL routines,
// fictional identities/catalog, no hosted URL or credentials accepted.
export async function runPackageRepackRaces(adapter,here) {
  await adapter.exec(readFileSync(join(here,'package-repack.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
  const actor='df100000-0000-4000-8000-000000000001',buyer='df100000-0000-4000-8000-000000000003';
  const owner='df200000-0000-4000-8000-000000000001',location='df500000-0000-4000-8000-000000000001';
  const variant='df700000-0000-4000-8000-000000000010',account='dfe00000-0000-4000-8000-000000000001';
  const snapshots=JSON.parse((await adapter.exec(`select jsonb_object_agg(r.receiving_reference,jsonb_build_object('id',b.id,'updated',b.updated_at,'version',s.version))
    from app_private.fulfillment_package_receipts r join public.batches b on b.id=r.batch_id
    join public.fulfillment_stock_balances s on s.batch_id=b.id where r.receiving_reference like 'RACE-%';`)).trim());
  const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
  const key=n=>`dff10000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.6);`;
  const requestLock=n=>`select pg_advisory_xact_lock(hashtextextended('${actor}:${key(n)}',0));`;
  const repack=(name,n,patch={})=>{const s=snapshots[name];return `select public.repack_fulfillment_product_packages('${owner}',null,'${location}','${s.id}','${s.updated}',${s.version},
    '${JSON.stringify({package_count:1,target_size:6,target_count:1,operation_reference:name,notes:'Synthetic physical repack',physically_repacked:true,identity_checked:true,condition_checked:true,expiry_checked:true,...patch})}','${key(n)}');`;};
  const parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{')));
  const scalar=async sql=>(await adapter.exec(sql)).trim();
  const available=name=>scalar(`select quantity_available from public.batches where id='${snapshots[name].id}';`);
  const balance=name=>scalar(`select quantity_on_hand from public.fulfillment_stock_balances where batch_id='${snapshots[name].id}';`);
  const events=name=>scalar(`select count(*) from app_private.fulfillment_package_repack_events where source_batch_id='${snapshots[name].id}';`);
  let checks=0;
  const eq=(...args)=>{assert.equal(...args);checks++;};
  const ne=(...args)=>{assert.notEqual(...args);checks++;};
  const match=(...args)=>{assert.match(...args);checks++;};

  const first=adapter.spawnSql(`begin;${identity(actor)}${requestLock(1)}${notice}${repack('RACE-RETRY',1)}commit;`);
  await first.waitLock();const retry=adapter.spawnSql(`begin;${identity(actor)}${repack('RACE-RETRY',1)}commit;`);
  const [a,b]=await Promise.all([first.done,retry.done]);
  eq(a.status,0,a.stderr);eq(b.status,0,b.stderr);
  eq(parse(a.stdout).repack_event_id,parse(b.stdout).repack_event_id);
  eq(JSON.stringify(parse(a.stdout).outputs),JSON.stringify(parse(b.stdout).outputs));
  eq(parse(a.stdout).replayed,false);eq(parse(b.stdout).replayed,true);
  eq(await available('RACE-RETRY'),'2');eq(await balance('RACE-RETRY'),'2');eq(await events('RACE-RETRY'),'1');
  eq(await scalar(`select count(*) from public.fulfillment_stock_ledger where request_id='${key(1)}';`),'1');

  const winner=adapter.spawnSql(`begin;${identity(actor)}${repack('RACE-CHOICE',2,{package_count:2,target_size:12})}${notice}commit;`);
  await winner.waitLock();const competing=adapter.spawnSql(`begin;${identity(actor)}${repack('RACE-CHOICE',3,{operation_reference:'SECOND-CONVERSION'})}commit;`);
  const [c,d]=await Promise.all([winner.done,competing.done]);
  eq(c.status,0,c.stderr);ne(d.status,0);match(d.stderr,/40001: fulfillment_repack_source_changed/);
  eq(await available('RACE-CHOICE'),'1');eq(await balance('RACE-CHOICE'),'1');eq(await events('RACE-CHOICE'),'1');

  const work=adapter.spawnSql(`begin;${identity(actor)}${repack('RACE-REF1',4,{operation_reference:'SHARED-WORK'})}${notice}commit;`);
  await work.waitLock();const repeatedWork=adapter.spawnSql(`begin;${identity(actor)}${repack('RACE-REF2',5,{operation_reference:'SHARED-WORK'})}commit;`);
  const [e,f]=await Promise.all([work.done,repeatedWork.done]);
  eq(e.status,0,e.stderr);ne(f.status,0);match(f.stderr,/fulfillment_repack_reference_exists/);
  eq(await available('RACE-REF2'),'3');eq(await events('RACE-REF2'),'0');

  const revoke=adapter.spawnSql(`begin;${requestLock(6)}${notice}update public.fulfillment_location_assignments set role='receiver'
    where client_membership_id='df300000-0000-4000-8000-000000000001';commit;`);
  await revoke.waitLock();const denied=adapter.spawnSql(`begin;${identity(actor)}${repack('RACE-REVOKE',6)}commit;`);
  const [g,h]=await Promise.all([revoke.done,denied.done]);
  eq(g.status,0,g.stderr);ne(h.status,0);match(h.stderr,/fulfillment_quality_manager_required/);
  eq(await available('RACE-REVOKE'),'3');eq(await events('RACE-REVOKE'),'0');
  await adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000001';`);
  const held=adapter.spawnSql(`begin;select 1 from public.batches where id='${snapshots['RACE-REVOKE'].id}' for update;${notice}
    update public.batches set status='held' where id='${snapshots['RACE-REVOKE'].id}';commit;`);
  await held.waitLock();const repackAfterHold=adapter.spawnSql(`begin;${identity(actor)}${repack('RACE-REVOKE',13)}commit;`);
  const [heldResult,blockedResult]=await Promise.all([held.done,repackAfterHold.done]);
  eq(heldResult.status,0,heldResult.stderr);ne(blockedResult.status,0);match(blockedResult.stderr,/fulfillment_repack_source_unavailable/);
  eq(await available('RACE-REVOKE'),'3');eq(await events('RACE-REVOKE'),'0');

  // Explicit synthetic commercial setup. No real product publication, pricing
  // approval or buyer provisioning occurs: all of this database is disposable.
  await adapter.exec(`insert into auth.users(id,email,email_confirmed_at) values('${buyer}','repack-buyer@example.test',now());
    insert into public.profiles(id,email) values('${buyer}','repack-buyer@example.test');
    insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) values('${owner}','standard','${actor}','Synthetic repack race');
    insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled) values('${owner}','repack-races','Synthetic repack race portal',true);
    insert into public.customers(id,tenant_id,email) values('dfc00000-0000-4000-8000-000000000001','${owner}','repack-buyer@example.test');
    insert into public.customer_addresses(id,tenant_id,customer_id,line1,city,region,postal_code,country)
      values('dfd00000-0000-4000-8000-000000000001','${owner}','dfc00000-0000-4000-8000-000000000001','100 Fictional Road','Reno','NV','89501','US');
    insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,currency,shipping_cents,tax_basis_points,fulfillment_location_id)
      values('${account}','${owner}','dfc00000-0000-4000-8000-000000000001','dfd00000-0000-4000-8000-000000000001','Synthetic approved buyer',true,'USD',0,0,'${location}');
    insert into public.bulk_buyer_members(account_id,user_id) values('${account}','${buyer}');
    update public.products set status='active',public_visible=true where id='df600000-0000-4000-8000-000000000001';
    update public.product_variants set status='active',public_visible=true where product_id='df600000-0000-4000-8000-000000000001';
    insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity)
      values('${account}','${owner}','${variant}','${snapshots['RACE-RESERVE'].id}',100,1,1,3),
      ('${account}','${owner}','${variant}','${snapshots['RACE-OUTPUT'].id}',100,1,1,3);`);
  const order=(name,n)=>`select public.submit_bulk_buyer_order('${key(n)}','${account}',
    '[{"variant_id":"${variant}","batch_id":"${snapshots[name].id}","quantity":1}]',100);`;
  const customer=adapter.spawnSql(`begin;${identity(buyer)}${order('RACE-RESERVE',7)}${notice}commit;`);
  await customer.waitLock();const repackAfterOrder=adapter.spawnSql(`begin;${identity(actor)}${repack('RACE-RESERVE',8)}commit;`);
  const [i,j]=await Promise.all([customer.done,repackAfterOrder.done]);
  eq(i.status,0,i.stderr);ne(j.status,0);match(j.stderr,/fulfillment_repack_source_changed/);
  eq(await available('RACE-RESERVE'),'2');eq(await balance('RACE-RESERVE'),'2');eq(await events('RACE-RESERVE'),'0');
  eq(await scalar(`select sum(quantity) from public.order_inventory_reservations where batch_id='${snapshots['RACE-RESERVE'].id}' and status='allocated';`),'1');
  const orderId=parse(i.stdout).order_id;
  await adapter.exec(`${identity(buyer)}select public.cancel_bulk_buyer_order('${orderId}','${key(9)}');`);
  eq(await available('RACE-RESERVE'),'3');eq(await balance('RACE-RESERVE'),'3');

  // Repacking first consumes all three ten-packs into two twelve-packs and six
  // quarantined singles. The real checkout must see zero, not the old three.
  const conversion=adapter.spawnSql(`begin;${identity(actor)}${repack('RACE-OUTPUT',10,{package_count:3,target_size:12,target_count:2})}${notice}commit;`);
  await conversion.waitLock();const customerAfterRepack=adapter.spawnSql(`begin;${identity(buyer)}${order('RACE-OUTPUT',11)}commit;`);
  const [k,l]=await Promise.all([conversion.done,customerAfterRepack.done]);
  eq(k.status,0,k.stderr);ne(l.status,0);match(l.stderr,/bulk_buyer_stock_or_quantity_invalid/);
  eq(await available('RACE-OUTPUT'),'0');eq(await balance('RACE-OUTPUT'),'0');eq(await events('RACE-OUTPUT'),'1');
  eq(await scalar(`select count(*) from public.order_inventory_reservations where batch_id='${snapshots['RACE-OUTPUT'].id}';`),'0');
  eq(await scalar(`select sum(o.item_count) from app_private.fulfillment_package_repack_outputs o join app_private.fulfillment_package_repack_events e on e.id=o.event_id
    where e.source_batch_id='${snapshots['RACE-OUTPUT'].id}';`),'30');
  const produced=parse(k.stdout).outputs[0];
  await adapter.exec(`insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents) values('${account}','${owner}','${produced.variant_id}','${produced.batch_id}',100);`);
  await assert.rejects(adapter.exec(`${identity(buyer)}select public.submit_bulk_buyer_order('${key(12)}','${account}',
    '[{"variant_id":"${produced.variant_id}","batch_id":"${produced.batch_id}","quantity":1}]',100);`),/bulk_buyer_stock_or_quantity_invalid/);checks++;
  eq(await scalar(`select count(*) from public.fulfillment_stock_balances s join app_private.fulfillment_package_repack_outputs o on o.batch_id=s.batch_id where s.quantity_on_hand<>0;`),'0');
  eq(await scalar('select count(*) from public.payment_transactions;'),'0');
  console.log(`Concurrent repacking: same-key retry converts once; competing work/source requests choose one; manager revocation denies; real customer checkout and repacking cannot consume the same stock; outputs stay quarantined (${checks} assertions).`);
  return checks;
}
