// Real PostgreSQL 17 with concurrent sessions, isolated in a new temporary
// directory. No connection URL or hosted target can be supplied.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import { randomBytes, createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStockRaces } from './races.mjs';
import { runCustomerRaces } from './customer-races.mjs';
import { runProductPackRaces } from './product-pack-races.mjs';
import { runProductReceivingRaces } from './product-receiving-races.mjs';
import { runPackageQualityRaces } from './package-quality-races.mjs';
import { runRepackPreviewRaces } from './repack-preview-races.mjs';
import { runPackageRepackRaces } from './package-repack-races.mjs';
import { runRepackWorkRaces } from './repack-work-races.mjs';
import { runRepackWorkCompletionRaces } from './repack-work-completion-races.mjs';
import { runRepackWorkExceptionRaces } from './repack-work-exception-races.mjs';
import { runRepackReconciliationRaces } from './repack-reconciliation-races.mjs';
import { runRepackReconciliationSaveRaces } from './repack-reconciliation-save-races.mjs';
import { runRepackParentSafetyRaces } from './repack-parent-safety-races.mjs';
import { runRepackOutputQualityRaces } from './repack-output-quality-races.mjs';
import { runRepackWorkUiContracts } from './repack-work-ui-contracts.mjs';
import { runPackingSnapshotContracts } from './packing-snapshot-contracts.mjs';
import { runPackingConfirmationContracts } from './packing-confirmation-contracts.mjs';
import {runPackingGatewayUpgradeContracts} from './packing-gateway-proposal-contracts.mjs';
import {runPackingGatewayCurrentContracts} from './packing-gateway-current-contracts.mjs';
import { runSkuLabelContracts } from './sku-label-contracts.mjs';
import { runReceivingScanContracts } from './receiving-scan-contracts.mjs';
import { runProductCatalogReadyContracts } from './product-catalog-ready-contracts.mjs';
import { runBuyerPackCatalogContracts } from './buyer-pack-catalog-contracts.mjs';
import { runPackTierPriceContracts } from './pack-tier-price-contracts.mjs';
import { runRegisteredPackTierCheckoutContracts } from './registered-pack-tier-checkout-contracts.mjs';
import { runInventoryOnlyPackContracts } from './inventory-only-pack-contracts.mjs';
import { runBuyerCatalogReviewContracts } from './buyer-catalog-review-contracts.mjs';
import { runBuyerCatalogConfirmationContracts } from './buyer-catalog-confirmation-contracts.mjs';
import { runBuyerAccountEligibilityContracts } from './buyer-account-eligibility-contracts.mjs';
import { runBuyerCatalogWithdrawalContracts } from './buyer-catalog-withdrawal-contracts.mjs';
import { runBuyerCatalogWithdrawalIndexContracts } from './buyer-catalog-withdrawal-index-contracts.mjs';
import { runBuyerCatalogRecoveryContracts } from './buyer-catalog-recovery-contracts.mjs';
import { runCustomerOrderConfirmationContracts } from './customer-order-confirmation-contracts.mjs';
import { runCustomerOrderIntentContracts } from './customer-order-intent-contracts.mjs';
import { runCustomerCancellationContracts } from './customer-cancellation-contracts.mjs';
import { runCustomerCancellationPaymentRaces } from './customer-cancellation-payment-races.mjs';
import { runProductSpecificationContracts } from './product-specification-contracts.mjs';
import { runReviewedCustomerSpecifications } from './reviewed-customer-specifications.mjs';
import { runDraftSpecificationCorrections } from './draft-specification-corrections.mjs';
import { runSpecificationCorrectionDiscovery } from './specification-correction-discovery.mjs';
import { runInventoryReleasePreflight } from './inventory-release-preflight.mjs';
import { runCustomerAccessContracts } from './customer-access-contracts.mjs';
import { runCustomerAccessApprovalContracts } from './customer-access-approval-contracts.mjs';
import {runBuyerSetupContracts} from './buyer-setup-contracts.mjs';
import {runReviewedBuyerSetupContracts} from './reviewed-buyer-setup-contracts.mjs';
import {runBuyerSetupIntentContracts} from './buyer-setup-intent-contracts.mjs';
import {runBuyerPortalSettingsContracts} from './buyer-portal-settings-contracts.mjs';
import {seedPriorPortalSettings,verifyPriorPortalSettings,runBuyerPortalIntentContracts} from './buyer-portal-intent-contracts.mjs';
import {runBuyerAccountSourceContracts} from './buyer-account-source-contracts.mjs';
import {seedPriorAccountSource,verifyPriorAccountSource,runBuyerSourceIntentContracts} from './buyer-source-intent-contracts.mjs';
import {assertSpecificationCandidateFlags,verifyAndApplySpecificationCandidate} from './specification-single-evaluation-candidate.mjs';

const here = dirname(fileURLToPath(import.meta.url));
assert.equal(process.argv.length,2,'This disposable rehearsal accepts no connection, target, credential or arguments.');
const specificationCandidate=assertSpecificationCandidateFlags(process.env);
const root = await mkdtemp(join(tmpdir(), 'strada-postgres-test-'));
assert.equal(dirname(resolve(root)), resolve(tmpdir()));
assert.ok(basename(root).startsWith('strada-postgres-test-'));
const port = await new Promise((done, reject) => {
  const socket = createServer();
  socket.once('error', reject);
  socket.listen(0, '127.0.0.1', () => { const port = socket.address().port; socket.close(() => done(port)); });
});
let logs = '';
const cluster = new EmbeddedPostgres({ databaseDir: join(root,'pgdata'), user: 'postgres',
  password: randomBytes(32).toString('hex'), port, authMethod: 'scram-sha-256', persistent: true,
  createPostgresUser: false, initdbFlags: ['--encoding=UTF8','--no-locale'],
  postgresFlags: ['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],
  onLog: value => { logs = (logs + String(value)).slice(-5000); },
  onError: value => { logs = (logs + String(value)).slice(-5000); },
});
function format(results) {
  return (Array.isArray(results) ? results : [results]).flatMap(result => result.rows)
    .map(row => Object.values(row).map(value => typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '')).join('|')).join('\n') + '\n';
}
async function query(sql,database='postgres') {
  const client = cluster.getPgClient(database,'127.0.0.1');
  try { await client.connect(); return await client.query(sql); } finally { await client.end(); }
}
const exec = async sql => format(await query(sql));
function databaseAdapter(database='postgres') { return { exec: async sql => format(await query(sql,database)),
 async withCommittedSql(sql,check) {
  const holder=cluster.getPgClient(database,'127.0.0.1');
  try {
    await holder.connect();await holder.query('begin');await holder.query(sql);
    const result=await check();await holder.query('commit');return result;
  } catch(error) {await holder.query('rollback');throw error;}
  finally {await holder.end();}
 },
 async withHeldSql(sql,check) {
  const holder=cluster.getPgClient(database,'127.0.0.1');
  try {
    await holder.connect();await holder.query('begin');await holder.query(sql);
    // Keep the lock until the contender actually returns, not until an assumed
    // connection/startup duration has elapsed on a loaded Windows host.
    return await check();
  } finally {try{await holder.query('rollback');}finally{await holder.end();}}
 },spawnSql(sql) {
  const client = cluster.getPgClient(database,'127.0.0.1');
  let release;
  const locked = new Promise(done => { release = done; });
  client.on('notice', notice => { if (notice.message === 'RACE_LOCK_HELD') release(); });
  const done = (async () => {
    try { await client.connect(); return { status: 0, stdout: format(await client.query(sql)), stderr: '' }; }
    catch (error) { return { status: 1, stdout: '', stderr: `${error.code}: ${error.message}` }; }
    finally { await client.end(); }
  })();
  return { done, waitLock: () => Promise.race([locked, done.then(result => { throw new Error(`Race ended before synchronization: ${result.stderr}`); })]) };
}}; }
try {
  await cluster.initialise();
  await cluster.start();
  console.log((await exec('select version()')).trim());
  await query(readFileSync(join(here,'auth-shim.sql'),'utf8'));
  const hashes = JSON.parse(readFileSync(join(here,'../artifact-hashes.json'),'utf8'));
  for (const [file, expected] of Object.entries(hashes)) {
    assert.equal(createHash('sha256').update(readFileSync(join(here,'..',file))).digest('hex'),expected,`Reviewed artifact: ${file}`);
  }
  // Preserve the installer's unrelated-object guard and exact ACL contract.
  await query(`create extension pgcrypto; create table public.synthetic_unrelated_records(id integer);
    create function public.synthetic_framework_helper() returns integer language sql as $$select 7$$;
    revoke all on function public.synthetic_framework_helper() from public;
    grant execute on function public.synthetic_framework_helper() to authenticated;`);
  const migrations = readdirSync(join(here,'../migrations')).filter(name => name.endsWith('.sql')).sort();
  const installer = readFileSync(join(here,'../migrations',migrations[0]),'utf8');
  await assert.rejects(query(installer), /standalone_requires_empty_application_database/);
  assert.equal((await exec(`select has_function_privilege('authenticated','public.synthetic_framework_helper()','EXECUTE')
    and to_regclass('public.synthetic_unrelated_records') is not null and to_regclass('public.tenants') is null;`)).trim(),'true');
  await query('drop table public.synthetic_unrelated_records');
  for (const name of migrations) {
    // Clone the genuine increment66 schema before installing the intent guard.
    // Its pre-upgrade event is created through the original public transaction,
    // not by disabling a trigger or fabricating a historical receipt.
    if(name==='20261018234500_buyer_portal_settings_intents.sql')await query('create database buyer_portal_legacy_prefix template postgres');
    if(name==='20261019010000_buyer_account_source_intents.sql')await query('create database buyer_source_legacy_prefix template postgres');
    if(name==='20261020113000_packing_registration_gateway.sql')await query('create database packing_legacy_prefix template postgres');
    await query(readFileSync(join(here,'../migrations',name),'utf8'));
  }
  const prefixAdapter=databaseAdapter('buyer_portal_legacy_prefix'),priorPortal=await seedPriorPortalSettings(prefixAdapter,here);
  const prefixChecks=await verifyPriorPortalSettings(prefixAdapter,priorPortal,readFileSync(join(here,'../migrations/20261018234500_buyer_portal_settings_intents.sql'),'utf8'));
  await query('drop database buyer_portal_legacy_prefix');
  const sourcePrefixAdapter=databaseAdapter('buyer_source_legacy_prefix'),priorSource=await seedPriorAccountSource(sourcePrefixAdapter,here);
  const sourcePrefixChecks=await verifyPriorAccountSource(sourcePrefixAdapter,priorSource,readFileSync(join(here,'../migrations/20261019010000_buyer_account_source_intents.sql'),'utf8'));
  await query('drop database buyer_source_legacy_prefix');
  assert.equal((await exec(`select has_function_privilege('authenticated','public.synthetic_framework_helper()','EXECUTE')
    and not has_function_privilege('anon','public.synthetic_framework_helper()','EXECUTE')
    and has_function_privilege('anon','public.digest(text,text)','EXECUTE');`)).trim(),'true');
  const releaseChecks = await runInventoryReleasePreflight({query},here);
  // Validate the installed release first; this separate candidate is NOT part
  // of its pins. All subsequent current/legacy-packing clones use the candidate.
  let candidateChecks=0;
  if(specificationCandidate){
    candidateChecks+=await verifyAndApplySpecificationCandidate(sql=>query(sql));
    candidateChecks+=await verifyAndApplySpecificationCandidate(sql=>query(sql,'packing_legacy_prefix'));
  }
  await query(readFileSync(join(here,'assertions.sql'),'utf8'));
  await query(readFileSync(join(here,'assertions.sql'),'utf8'),'packing_legacy_prefix');
  let count = 4 + releaseChecks + prefixChecks + sourcePrefixChecks + candidateChecks;
  for (const name of ['provider-access','fulfillment_locations_and_sku_mappings','fulfillment_online_pos',
    'fulfillment_payment_hardware','fulfillment_workspace_settings','fulfillment_dashboard_actions',
    'fulfillment_access_management','fulfillment_external_provider_readiness','customer-ordering','product-pack-identity','product-specifications','product-pack-receiving','package-quality','repack-preview','package-repack','repack-work','repack-work-completion','repack-work-exception','repack-reconciliation-preview','repack-reconciliation','repack-parent-safety','repack-output-quality','standalone-isolation']) {
    try {
      const result = format(await query(readFileSync(join(here,`${name}.sql`),'utf8')));
      const assertions = (result.match(/ok: /g) ?? []).length;
      count += assertions;
      console.log(`${name}: ${assertions} assertions passed`);
    } catch (error) { throw new Error(`${name}: ${error.code}: ${error.message}\n${error.where ?? ''}`); }
  }
  // Keep only clones that still have an unrun group. Every original invocation
  // stays in its original order; shared multi-group fixtures stay together.
  // This bounds local disk/memory pressure without changing statement_timeout.
  const cloneUses=new Map([["buyer_portal_settings_contracts",1],["buyer_portal_intent_contracts",1],["buyer_setup_intent_contracts",1],["reviewed_buyer_setup_contracts",1],["customer_access_approval_contracts",1],["buyer_setup_contracts",1],["draft_specification_corrections",2],["customer_access_contracts",1],["customer_cancellation_payment_races",1],["customer_cancellation_contracts",1],["customer_order_intent_contracts",1],["customer_order_confirmation_contracts",1],["buyer_account_eligibility_contracts",1],["repack_output_quality_races",1],["buyer_catalog_review_contracts",5],["inventory_only_pack_contracts",1],["registered_pack_tier_checkout_contracts",1],["pack_tier_price_contracts",1],["product_catalog_ready_contracts",1],["buyer_pack_catalog_contracts",1],["customer_races",1],["product_pack_races",1],["product_specification_contracts",1],["reviewed_customer_specifications",1],["product_receiving_races",1],["package_quality_races",1],["repack_preview_races",1],["package_repack_races",1],["repack_work_races",1],["repack_work_completion_races",1],["repack_work_exception_races",1],["repack_reconciliation_races",1],["repack_reconciliation_save_races",1],["repack_parent_safety_races",1],["repack_work_ui_contracts",1],["packing_snapshot_contracts",3],["receiving_scan_contracts",1]]),liveClones=new Set();
  cloneUses.set('buyer_account_source_contracts',1);
  cloneUses.set('buyer_source_intent_contracts',1);
  cloneUses.set('packing_gateway_upgrade',1);cloneUses.set('packing_gateway_current',1);
  async function withClone(name,run){
    assert.ok(cloneUses.has(name)&&/^[a-z_]+$/.test(name)&&!['postgres','template0','template1'].includes(name));
    assert.ok(cloneUses.get(name)>0,'Only declared unrun synthetic groups may use a clone.');
    const prefix=name==='packing_snapshot_contracts'||name==='packing_gateway_upgrade';
    if(!liveClones.has(name)){await query('create database '+name+' template '+(prefix?'packing_legacy_prefix':'postgres'));liveClones.add(name);}
    const checks=await run(databaseAdapter(name));cloneUses.set(name,cloneUses.get(name)-1);
    if(cloneUses.get(name)===0){await query('drop database '+name);liveClones.delete(name);}
    return checks;
  }
  count += await withClone('buyer_source_intent_contracts',adapter=>runBuyerSourceIntentContracts(adapter,here));
  count += await withClone('buyer_account_source_contracts',adapter=>runBuyerAccountSourceContracts(adapter,here));
  count += await withClone('buyer_portal_settings_contracts',adapter=>runBuyerPortalSettingsContracts(adapter,here));
  count += await withClone('buyer_portal_intent_contracts',adapter=>runBuyerPortalIntentContracts(adapter,here));
  count += await withClone('buyer_setup_intent_contracts',adapter=>runBuyerSetupIntentContracts(adapter,here));
  count += await withClone('reviewed_buyer_setup_contracts',adapter=>runReviewedBuyerSetupContracts(adapter,here));
  count += await withClone('customer_access_approval_contracts',adapter=>runCustomerAccessApprovalContracts(adapter,here));
  count += await withClone('buyer_setup_contracts',adapter=>runBuyerSetupContracts(adapter,here));
  count += await withClone('draft_specification_corrections',adapter=>runDraftSpecificationCorrections(adapter,here));
  count += await withClone('customer_access_contracts',adapter=>runCustomerAccessContracts(adapter,here));
  count += await withClone('draft_specification_corrections',adapter=>runSpecificationCorrectionDiscovery(adapter));
  count += await withClone('customer_cancellation_payment_races',adapter=>runCustomerCancellationPaymentRaces(adapter,here));
  count += await withClone('customer_cancellation_contracts',adapter=>runCustomerCancellationContracts(adapter,here));
  count += await withClone('customer_order_intent_contracts',adapter=>runCustomerOrderIntentContracts(adapter,here));
  count += await withClone('customer_order_confirmation_contracts',adapter=>runCustomerOrderConfirmationContracts(adapter,here));
  count += await withClone('buyer_account_eligibility_contracts',adapter=>runBuyerAccountEligibilityContracts(adapter,here));
  count += await withClone('repack_output_quality_races',adapter=>runRepackOutputQualityRaces(adapter,here));
  count += await withClone('buyer_catalog_review_contracts',adapter=>runBuyerCatalogReviewContracts(adapter,here));
  count += await withClone('buyer_catalog_review_contracts',adapter=>runBuyerCatalogConfirmationContracts(adapter));
  count += await withClone('buyer_catalog_review_contracts',adapter=>runBuyerCatalogWithdrawalContracts(adapter));
  count += await withClone('buyer_catalog_review_contracts',adapter=>runBuyerCatalogRecoveryContracts(adapter));
  count += await withClone('buyer_catalog_review_contracts',adapter=>runBuyerCatalogWithdrawalIndexContracts(adapter));
  count += await withClone('inventory_only_pack_contracts',adapter=>runInventoryOnlyPackContracts(adapter,here));
  count += await withClone('registered_pack_tier_checkout_contracts',adapter=>runRegisteredPackTierCheckoutContracts(adapter,here));
  count += await withClone('pack_tier_price_contracts',adapter=>runPackTierPriceContracts(adapter));
  count += await withClone('product_catalog_ready_contracts',adapter=>runProductCatalogReadyContracts(adapter));
  count += await withClone('buyer_pack_catalog_contracts',adapter=>runBuyerPackCatalogContracts(adapter,here));
  count += await withClone('customer_races',adapter=>runCustomerRaces(adapter,here));
  count += await withClone('product_pack_races',adapter=>runProductPackRaces(adapter,here));
  count += await withClone('product_specification_contracts',adapter=>runProductSpecificationContracts(adapter,here));
  count += await withClone('reviewed_customer_specifications',adapter=>runReviewedCustomerSpecifications(adapter,here));
  count += await withClone('product_receiving_races',adapter=>runProductReceivingRaces(adapter,here));
  count += await withClone('package_quality_races',adapter=>runPackageQualityRaces(adapter,here));
  count += await withClone('repack_preview_races',adapter=>runRepackPreviewRaces(adapter,here));
  count += await withClone('package_repack_races',adapter=>runPackageRepackRaces(adapter,here));
  count += await withClone('repack_work_races',adapter=>runRepackWorkRaces(adapter,here));
  count += await withClone('repack_work_completion_races',adapter=>runRepackWorkCompletionRaces(adapter,here));
  count += await withClone('repack_work_exception_races',adapter=>runRepackWorkExceptionRaces(adapter,here));
  count += await withClone('repack_reconciliation_races',adapter=>runRepackReconciliationRaces(adapter,here));
  count += await withClone('repack_reconciliation_save_races',adapter=>runRepackReconciliationSaveRaces(adapter,here));
  count += await withClone('repack_parent_safety_races',adapter=>runRepackParentSafetyRaces(adapter,here));
  count += await withClone('repack_work_ui_contracts',adapter=>runRepackWorkUiContracts(adapter,here));
  count += await withClone('packing_snapshot_contracts',adapter=>runPackingSnapshotContracts(adapter,here));
  count += await withClone('packing_snapshot_contracts',adapter=>runPackingConfirmationContracts(adapter));
  count += await withClone('packing_snapshot_contracts',adapter=>runSkuLabelContracts(adapter));
  console.log('The three preceding packing groups are pre-gateway prefix regression only, not mandatory-candidate acceptance.');
  count += await withClone('packing_gateway_upgrade',async adapter=>{
   const gateway=readFileSync(join(here,'../migrations/20261020113000_packing_registration_gateway.sql'),'utf8');
   return await runPackingSnapshotContracts(adapter,here)+await runPackingGatewayUpgradeContracts(adapter,gateway)+await runSkuLabelContracts(adapter);
  });
  count += await withClone('packing_gateway_current',async adapter=>await runPackingSnapshotContracts(adapter,here)+await runPackingGatewayCurrentContracts(adapter)+await runSkuLabelContracts(adapter));
  await query('drop database packing_legacy_prefix');
  count += await withClone('receiving_scan_contracts',adapter=>runReceivingScanContracts(adapter,here));
  assert.equal(liveClones.size,0);assert.ok([...cloneUses.values()].every(n=>n===0),'Every declared group ran exactly once.');
  count += await runStockRaces(null, here, databaseAdapter());
  console.log(`Temporary loopback PostgreSQL 17: ${count} assertions passed. No hosted service or persistent database used.`);
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await cluster.stop();
  // Only this checked, mkdtemp-created test directory is removed.
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:300});
}
