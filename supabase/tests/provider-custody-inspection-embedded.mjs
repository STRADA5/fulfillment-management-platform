// Runs the installed inspection gate with fictional roles in memory only.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

assert.equal(process.argv.length, 2, 'No connection or target arguments accepted');
const db = new PGlite({ extensions: { pgcrypto } });
const file = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const [owner, operator, provider, relationship, warehouse, otherWarehouse, address,
  manager, inspector, ownerReviewer, staffMembership, managerMembership, ownerMembership, request] =
  Array.from({ length: 14 }, () => randomUUID());
const claims = (actor) => `set local request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';
  set local request.jwt.claim.role='authenticated';`;
const query = async (sql) => (await db.query(sql)).rows[0];
const asActor = async (actor, sql, publicApi = false) => db.transaction(async (tx) => {
  await tx.exec(claims(actor) + (publicApi ? 'set local role authenticated;' : ''));
  return (await tx.query(sql)).rows[0];
});
const gate = (location, custodian = provider) => `select app_private.require_fulfillment_package_reviewer(
  '${owner}', '${custodian}', '${location}') as actor`;
const locationScope = (actor, location) => query(`select app_private.can_work_fulfillment_location(
  '${actor}', '${location}', array['manager']) as allowed`);
const rejected = (code, message) => (error) => error.code === code && error.message === message;

try {
  const pins = Object.entries(JSON.parse(await file('../artifact-hashes.json')));
  const checkPins = async () => {
    for (const [path, hash] of pins) {
      assert.equal(createHash('sha256').update(await file(`../${path}`)).digest('hex'), hash, path);
    }
  };
  await checkPins();
  const migrations = (await readdir(new URL('../migrations/', import.meta.url))).filter((name) => name.endsWith('.sql')).sort();
  assert.equal(migrations.length, 51);
  await db.exec(await file('auth-shim.sql'));
  for (const migration of migrations) await db.exec(await file(`../migrations/${migration}`));
  await db.exec(await file('assertions.sql'));

  await db.exec(`
    insert into auth.users(id,email,email_confirmed_at) values
      ('${manager}','provider-manager@example.test',now()),
      ('${inspector}','warehouse-staff@example.test',now()),
      ('${ownerReviewer}','owner-reviewer@example.test',now());
    insert into public.profiles(id,email) select id,email from auth.users;
    insert into public.tenants(id,name,slug,support_email,status) values
      ('${owner}','Fictional Stock Owner','fictional-stock-owner','owner@example.test','active'),
      ('${operator}','Fictional Custodian','fictional-custodian','custodian@example.test','active');
    insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status,created_by)
      values('${provider}','${operator}','internal','active','${manager}');
    insert into public.fulfillment_provider_services(provider_id,service_key,status)
      values('${provider}','fulfillment','enabled');
    insert into public.fulfillment_client_relationships(id,provider_id,client_tenant_id,status,requested_by,accepted_by,accepted_at)
      values('${relationship}','${provider}','${owner}','active','${manager}','${ownerReviewer}',now());
    insert into public.fulfillment_client_services(relationship_id,service_key,status)
      values('${relationship}','fulfillment','enabled');
    insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by)
      values('${owner}','${ownerReviewer}');
    insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by)
      values('${ownerMembership}','${owner}','${ownerReviewer}','client_owner','${ownerReviewer}');
    insert into public.fulfillment_provider_members(id,provider_id,user_id,role,created_by) values
      ('${staffMembership}','${provider}','${inspector}','warehouse_staff','${manager}'),
      ('${managerMembership}','${provider}','${manager}','provider_manager','${manager}'),
      ('${randomUUID()}','${provider}','${ownerReviewer}','warehouse_staff','${manager}');
    insert into public.fulfillment_location_addresses(id,name,line1,city,region,postal_code)
      values('${address}','Synthetic address','10 Example Lane','Example City','FL','00000');
    insert into public.fulfillment_locations(id,provider_id,kind,code,name,timezone,address_id,created_by) values
      ('${warehouse}','${provider}','warehouse','FIXTURE-1','Assigned warehouse','America/Chicago','${address}','${manager}'),
      ('${otherWarehouse}','${provider}','warehouse','FIXTURE-2','Other warehouse','America/Chicago','${address}','${manager}');
  `);

  assert.equal((await locationScope(inspector, warehouse)).allowed, false);
  const assign = (member, key) => `select public.set_fulfillment_location_assignment(
    '${warehouse}', 'provider', '${member}', 'manager', 'active', null, '${key}') as receipt`;
  await assert.rejects(asActor(inspector, assign(staffMembership, request), true),
    rejected('42501', 'fulfillment_provider_manager_required'));
  const { receipt } = await asActor(manager, assign(staffMembership, request), true);
  assert.equal(receipt.status, 'active');
  assert.deepEqual((await asActor(manager, assign(staffMembership, request), true)).receipt, receipt);
  assert.equal((await query(`select count(*)::int as count from public.fulfillment_access_audit
    where action='location_assignment_changed' and subject_id='${receipt.assignment_id}' and actor_user_id='${manager}'`)).count, 1);
  assert.equal((await locationScope(inspector, warehouse)).allowed, true);
  assert.equal((await locationScope(inspector, otherWarehouse)).allowed, false);
  assert.equal((await query(`select role from public.fulfillment_provider_members where id='${staffMembership}'`)).role, 'warehouse_staff');

  // The staff workflow invokes this private gate internally. The test sets only
  // fictional session claims and calls the installed gate as the test DB owner.
  await assert.rejects(asActor(inspector, gate(warehouse)), rejected('42501', 'fulfillment_receiving_access_denied'));
  const controlMembership = (await query(`select id from public.fulfillment_provider_members
    where provider_id='${provider}' and user_id='${ownerReviewer}'`)).id;
  await asActor(manager, assign(controlMembership, randomUUID()), true);
  assert.equal((await asActor(ownerReviewer, gate(warehouse))).actor, ownerReviewer);
  await assert.rejects(asActor(ownerReviewer, gate(otherWarehouse)), rejected('42501', 'fulfillment_receiving_location_required'));
  await assert.rejects(asActor(ownerReviewer, gate(warehouse, operator)), rejected('23514', 'fulfillment_stock_scope_invalid'));
  await db.exec(`update public.fulfillment_client_services set status='disabled' where relationship_id='${relationship}';`);
  await assert.rejects(asActor(ownerReviewer, gate(warehouse)), rejected('42501', 'fulfillment_relationship_required'));
  await checkPins();
  console.log(`Provider custody inspection: 13 assertions passed; ${pins.length} pins unchanged. Warehouse staff assignment succeeds, but the installed inspection gate denies the staff role. Owner control is limited to the assigned warehouse with active custody.`);
} finally {
  await db.close();
}
