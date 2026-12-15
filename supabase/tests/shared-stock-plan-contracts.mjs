import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadProduction } from "../../tests/helpers/load-production.mjs";

// Invoked only inside the established owned, disposable, loopback-only runner.
// Exercise real source records and existing repack holds. This is not a shared
// checkout writer or a test of a future shared-order transaction.
export async function runSharedStockPlanContracts(adapter, here) {
  const { previewSharedStockCapacity, planSharedStockReservation } = loadProduction("lib/fulfillment-inventory/shared-stock-plan.ts");
  const owner = "df200000-0000-4000-8000-000000000001";
  const location = "df500000-0000-4000-8000-000000000001";
  const content = "df600000-0000-4000-8000-000000000001";
  const actor = "df100000-0000-4000-8000-000000000001";
  const identity = `set local role authenticated;set local request.jwt.claim.role='authenticated';
    select set_config('request.jwt.claims','{"sub":"${actor}","role":"authenticated"}',true);`;
  const literal = value => "'" + String(value).replaceAll("'", "''") + "'";
  const seed = await readFile(join(here, "repack-preview.sql"), "utf8");
  const testMarker = seed.indexOf("select ok(has_function_privilege");
  assert.ok(testMarker > 0, "The existing fictional fixture preamble is required");
  await adapter.exec(seed.slice(0, testMarker) + `
    ${identity}
    insert into repack_refs values
      ('SHARED-PLAN-EARLY',pg_temp.repack_receive('SHARED-PLAN-EARLY',10,1,current_date+30)),
      ('SHARED-PLAN-LATE',pg_temp.repack_receive('SHARED-PLAN-LATE',10,1,current_date+60));
    select pg_temp.repack_release(key) from repack_refs order by key;
    commit;`);
  const readSql = `select jsonb_build_object(
    'scope',jsonb_build_object('ownerId','${owner}','custodianId',null,'locationId','${location}','contentId','${content}'),
    'asOfDate',current_date::text,
    'sources',(select jsonb_agg(jsonb_build_object(
      'ownerId',s.stock_owner_tenant_id,'custodianId',s.custodian_provider_id,'locationId',s.location_id,'contentId',b.product_id,
      'batchId',b.id,'batchUpdatedAt',b.updated_at,'balanceId',s.id,'balanceVersion',s.version,'receiptId',r.id,
      'variantId',r.variant_id,'sku',r.sku,'supplierLot',r.supplier_lot_number,'expiresOn',b.expires_at,
      'unitsPerPackage',r.units_per_pack,'batchAvailablePackages',b.quantity_available,'balancePackages',s.quantity_on_hand,
      'available',b.status='available' and b.deleted_at is null,
      'qualityReleaseId',q.id,'repackPermitted',true,
      'soleSourceBalance',not exists(select 1 from public.fulfillment_stock_balances other where other.batch_id=b.id and other.id<>s.id and other.quantity_on_hand>0),
      'hasActiveReservation',exists(select 1 from public.order_inventory_reservations ar where ar.batch_id=b.id and ar.status in ('reserved','allocated'))
    ) order by b.id) from app_private.fulfillment_package_receipts r
      join public.batches b on b.id=r.batch_id
      join public.fulfillment_stock_balances s on s.batch_id=b.id and s.stock_owner_tenant_id=r.owner_tenant_id
        and s.custodian_provider_id is not distinct from r.custodian_provider_id and s.location_id=r.location_id
      left join app_private.fulfillment_package_quality_events q on q.batch_id=b.id and q.receipt_id=r.id and q.decision='release'
      where r.owner_tenant_id='${owner}' and r.location_id='${location}'
        and r.receiving_reference in ('SHARED-PLAN-EARLY','SHARED-PLAN-LATE')),
    'targets',(select jsonb_agg(jsonb_build_object('size',p.units_per_pack,'variantId',p.variant_id,'sku',p.sku) order by p.units_per_pack)
      from app_private.fulfillment_variant_packs p where p.product_id='${content}')
  ) as snapshot;`;
  const before = JSON.parse((await adapter.exec(readSql)).trim());
  let checks = 0;
  const equal = (...args) => { assert.equal(...args); checks++; };
  const deep = (...args) => { assert.deepEqual(...args); checks++; };
  equal(before.sources.length, 2);
  equal(before.sources[0].supplierLot, before.sources[1].supplierLot);
  equal(before.sources.every(x => x.qualityReleaseId && x.balancePackages === 1 && !x.hasActiveReservation), true);
  deep(previewSharedStockCapacity(before), {1:20,6:3,10:2,12:1});
  const demand = [{size:6,packages:1},{size:12,packages:1}];
  const plan = planSharedStockReservation(before, demand);
  equal(plan.kind, "plan");
  equal(plan.sources.length, 2);
  deep(plan.sources.map(x => x.unitsForDemand), [10, 8]);
  equal(plan.sources[0].expiresOn < plan.sources[1].expiresOn, true);
  equal(plan.remainderUnitsFromOpenedPackages, 2);
  deep(plan.projectedAfterReviewedRepack, {1:2,6:0,10:0,12:0});
  deep(JSON.parse((await adapter.exec(readSql)).trim()), before);

  const first = plan.sources[0];
  if (adapter.withHeldSql) {
    await adapter.withHeldSql(`select 1 from public.batches where id=${literal(first.batchId)} for update;`, async () => {
      const contender = await adapter.spawnSql(`select 1 from public.batches where id=${literal(first.batchId)} for update nowait;`).done;
      equal(contender.status, 1);
      assert.match(contender.stderr, /55P03/); checks++;
    });
  }

  await adapter.withRolledBackSql("", async query => {
    const request = "dff40000-0000-4000-8000-000000000001";
    const payload = JSON.stringify({package_count:1,target_size:6,target_count:1,operation_reference:"SHARED-PLAN-STAGE",
      notes:"Fictional existing repack hold for planner verification",identity_checked:true,physical_work_not_started:true});
    const stageSql = `select public.stage_fulfillment_repack_work('${owner}',null,'${location}',${literal(first.batchId)},
      ${literal(first.batchUpdatedAt)},${first.balanceVersion},${literal(payload)},'${request}') as result;`;
    await query(identity);
    const staged = (await query(stageSql)).rows[0].result;
    equal(staged.inventory_deducted, false);
    equal(staged.hold_saved, true);
    const replay = (await query(stageSql)).rows[0].result;
    equal(replay.work_id, staged.work_id);
    equal(replay.replayed, true);
    await query("reset role;");
    const held = (await query(readSql)).rows[0].snapshot;
    deep(previewSharedStockCapacity(held), {1:10,6:1,10:1,12:0});
    equal(planSharedStockReservation(held, demand).kind, "insufficient_stock");

    await query(identity);
    const cancelled = (await query(`select public.cancel_untouched_fulfillment_repack_work('${owner}',null,'${location}',${literal(staged.work_id)},1,
      '{"source_packages_counted":1,"goods_untouched":true,"identity_checked":true,"condition_checked":true,"inspection_reference":"SHARED-PLAN-CANCEL","notes":"Fictional untouched package count"}',
      'dff40000-0000-4000-8000-000000000002') as result;`)).rows[0].result;
    equal(cancelled.work_id, staged.work_id);
    await query("reset role;");
    const restored = (await query(readSql)).rows[0].snapshot;
    deep(previewSharedStockCapacity(restored), {1:20,6:3,10:2,12:1});
  });
  deep(JSON.parse((await adapter.exec(readSql)).trim()), before);
  return checks;
}
