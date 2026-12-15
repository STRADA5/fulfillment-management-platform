import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
// Only a new runner-created disposable database; no URL/target option.
export async function runReceivingScanContracts(adapter,here) {
 await adapter.exec(readFileSync(join(here,'product-pack-receiving.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='dd200000-0000-4000-8000-000000000001',actor='dd100000-0000-4000-8000-000000000001',location='dd500000-0000-4000-8000-000000000001';
 const identity=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const quote=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`,parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 let checks=0;const eq=(...args)=>{assert.equal(...args);checks++;};
 const session=async()=>({client:{rpc:async(name,args)=>{
  if(name==='read_fulfillment_receiving_setup')return {data:parse(await adapter.exec(`${identity}select public.read_fulfillment_receiving_setup('${args.p_owner}',${args.p_page});`))};
  eq(name,'receive_fulfillment_product_packages');eq(args.p_owner,owner);eq(args.p_location,location);eq(args.p_custodian,null);
  return {data:parse(await adapter.exec(`${identity}select public.receive_fulfillment_product_packages('${owner}',null,'${location}',${quote(args.p_data)},'${args.p_request}');`))};
 }}});
 const read=loadProduction('lib/fulfillment-inventory/receiving.ts',{'@/lib/fulfillment-operations/data':{getFulfillmentSession:session}});
 const {receivePackagesAction}=loadProduction('app/(fulfillment)/fulfillment/receiving/actions.ts',{'@/lib/fulfillment-operations/data':{getFulfillmentSession:session},'next/cache':{revalidatePath:path=>eq(path,'/fulfillment/receiving')}});
 const {checkReceivingScan}=loadProduction('lib/fulfillment-inventory/receiving-scan.ts');
 const setup=await read.readReceivingSetup(owner);eq(setup.packs.length,4);
 const counts=()=>scalar(`select jsonb_build_array((select count(*) from app_private.fulfillment_package_receipts),(select count(*) from public.batches),(select count(*) from public.fulfillment_access_request_receipts),(select count(*) from public.fulfillment_stock_ledger));`);
 const before=await counts();
 for(const pack of setup.packs){const input={ownerTenantId:owner,variantId:pack.variant_id,rawSku:pack.sku};eq(checkReceivingScan(setup,input)?.variant_id,pack.variant_id);eq(checkReceivingScan(setup,input)?.units_per_pack,pack.units_per_pack);}
 eq(await counts(),before,'repeated scan identity checks do not receive stock');
 let n=0;
 for(const pack of setup.packs){
  const scanned=checkReceivingScan(setup,{ownerTenantId:owner,variantId:pack.variant_id,rawSku:pack.sku});assert.ok(scanned);checks++;
  const form=new FormData(),reference=`SCAN-${pack.units_per_pack}`;
  for(const [key,value]of Object.entries({ownerTenantId:owner,requestId:`ee800000-0000-4000-8000-${String(++n).padStart(12,'0')}`,locationId:location,custodianProviderId:'',variantId:scanned.variant_id,
   packageCount:'2',receivingReference:reference,supplierLot:'SCAN-LOT',manufacturedKnowledge:'unknown',manufacturedAt:'',expiryKnowledge:'unknown',expiresAt:'',conditionNotes:'Synthetic counted scan receipt',reviewed:'yes'}))form.set(key,value);
  const first=await receivePackagesAction({},form);assert.ok(first.saved,first.error);checks++;
  eq(first.saved.sku,pack.sku);eq(first.saved.package_count,2);eq(first.saved.item_count,2*pack.units_per_pack);eq(first.saved.quantity_available_at_receipt,0);eq(first.saved.batch_status_at_receipt,'quarantined');
  const replay=await receivePackagesAction({},form);eq(replay.saved?.receipt_id,first.saved.receipt_id);eq(replay.saved?.replayed,true);
  eq(await scalar(`select count(*) from app_private.fulfillment_package_receipts where receiving_reference='${reference}';`),'1');
 }
 eq(await scalar(`select count(*) from public.batches where id in(select batch_id from app_private.fulfillment_package_receipts where receiving_reference like 'SCAN-%') and (quantity_available<>0 or quantity_received<>2 or status<>'quarantined');`),'0');
 await adapter.exec(`update public.fulfillment_location_assignments set status='disabled' where location_id='${location}';`);
 const denied=await adapter.spawnSql(`${identity}select public.receive_fulfillment_product_packages('${owner}',null,'${location}',jsonb_build_object('variant_id','${setup.packs[0].variant_id}','package_count',1,'receiving_reference','SCAN-DENIED','supplier_lot_number','SCAN-LOT'),'ee800000-0000-4000-8000-000000000099');`).done;
 eq(denied.status,1);assert.match(denied.stderr,/fulfillment_receiving_location_required/);checks++;
 eq(await scalar(`select count(*) from app_private.fulfillment_package_receipts where receiving_reference='SCAN-DENIED';`),'0');
 console.log(`Receiving scan: ${checks} real scoped-read, explicit-count, quarantine, replay and revoked-source assertions passed.`);return checks;
}
