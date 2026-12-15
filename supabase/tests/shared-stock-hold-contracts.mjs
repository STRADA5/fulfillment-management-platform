import assert from "node:assert/strict";

// Only after the two fictional receipts in the shared planner cohort exist.
export async function runSharedStockHoldContracts(adapter) {
  const owner = "df200000-0000-4000-8000-000000000001";
  const location = "df500000-0000-4000-8000-000000000001";
  const product = "df600000-0000-4000-8000-000000000001";
  const actor = "df100000-0000-4000-8000-000000000001";
  const receiver = "df100000-0000-4000-8000-000000000002";
  const request = n => `dfb10000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const lit = v => `'${String(v).replaceAll("'", "''")}'`;
  const identity = (sub=actor) => `set local request.jwt.claim.role='authenticated';
    set local request.jwt.claims='{"sub":"${sub}","role":"authenticated"}';`;
  const stage = (n, targets={6:1,12:1}) => `select app_private.stage_shared_stock_assembly_hold('${owner}',null,'${location}','${product}',${lit(JSON.stringify(targets))},'${request(n)}');`;
  const call = async (sql,sub=actor) => JSON.parse((await adapter.exec(`begin;${identity(sub)}${sql}commit;`)).trim());
  let checks=0;
  const eq=(...args)=>{assert.equal(...args);checks++;};
  const deep=(...args)=>{assert.deepEqual(...args);checks++;};
  const reject=async(sql,error,sub=actor)=>{
    const result=await adapter.spawnSql(`begin;${identity(sub)}${sql}commit;`).done;
    eq(result.status,1);
    assert.match(result.stderr,error);checks++;
  };
  const state=async()=>JSON.parse((await adapter.exec(`select jsonb_build_object(
    'holds',(select count(*) from app_private.shared_stock_assembly_holds),
    'releases',(select count(*) from app_private.shared_stock_assembly_releases),
    'orders',(select count(*) from public.order_inventory_reservations),
    'ledger',(select count(*) from public.fulfillment_stock_ledger),
    'sources',(select jsonb_agg(jsonb_build_object('id',b.id,'status',b.status,'count',b.quantity_available,'balance',s.quantity_on_hand) order by b.id)
      from public.batches b join public.fulfillment_stock_balances s on s.batch_id=b.id where b.product_id='${product}'));`)).trim());
  const original=await state();
  eq(original.sources.length,2);
  await reject(stage(1), /42501/,receiver);
  await reject(`set local role authenticated;${stage(1)}`, /42501/);
  await reject(stage(1,{12:2}), /23514: shared_stock_hold_insufficient/);
  deep(await state(),original);

  await adapter.withHeldSql(`${identity()}${stage(2)}`,async()=>{
    // Different key competes for both real lots before the first transaction commits.
    await reject(stage(3), /40001: shared_stock_hold_busy/);
    await reject(stage(2), /40001: shared_stock_hold_busy/);
  });
  deep(await state(),original);

  const held=await call(stage(2));
  eq(held.status,"awaiting_assembly");
  eq(held.requested_units,18);
  const during=await state();
  eq(during.holds,1);
  eq(during.orders,original.orders);
  eq(during.ledger,original.ledger);
  deep(during.sources,original.sources.map(s=>({...s,status:"held"})));
  const allocation=JSON.parse((await adapter.exec(`select jsonb_agg(jsonb_build_object('units',units_for_demand,'receipt',receipt_id,'expires',expires_on) order by expires_on)
    from app_private.shared_stock_assembly_sources where hold_id=${lit(held.hold_id)};`)).trim());
  deep(allocation.map(s=>s.units),[10,8]);
  assert.notEqual(allocation[0].receipt,allocation[1].receipt);checks++;
  deep(await call(stage(2)),{...held,replayed:true});
  await reject(stage(2,{10:1}), /23505: shared_stock_hold_request_conflict/);
  await reject(stage(3), /23514: shared_stock_hold_insufficient/);
  await reject(`update public.batches set status='available' where id=${lit(during.sources[0].id)};`, /23514: shared_stock_source_held/);
  await reject(`update public.fulfillment_stock_balances set quantity_on_hand=0 where batch_id=${lit(during.sources[0].id)};`, /23514: shared_stock_source_held/);
  deep(await state(),during);

  const inspection={counts:Object.fromEntries(during.sources.map(s=>[s.id,s.count])),untouched:true,identity_checked:true,condition_checked:true,reference:"Synthetic unopened stock inspection"};
  const release=(review=inspection,n=4)=>`select app_private.release_untouched_shared_stock_hold(${lit(held.hold_id)},${lit(JSON.stringify(review))},'${request(n)}');`;
  await reject(release({...inspection,counts:{}}), /23514: shared_stock_release_review_changed/);
  await adapter.withRolledBackSql(`update public.batches set status='recalled' where id=${lit(during.sources[0].id)};`,async query=>{
    await query(identity());
    await assert.rejects(query(release()),{code:"23514",message:"shared_stock_release_review_changed"});checks++;
  });
  deep(await state(),during);
  const released=await call(release());
  eq(released.status,"released_untouched");
  deep(await call(release()),{...released,replayed:true});
  eq((await call(stage(2))).status,"released_untouched");
  deep(await state(),{...original,holds:1,releases:1});
  return checks;
}
