import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';

// Called only with the native runner's freshly cloned, disposable loopback DB.
// The real application action/validators consume real RPC JSON, not UI mocks.
export async function runRepackWorkUiContracts(adapter,here) {
 await adapter.exec(readFileSync(join(here,'repack-work-completion.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='df200000-0000-4000-8000-000000000001',location='df500000-0000-4000-8000-000000000001',actor='df100000-0000-4000-8000-000000000001';
 const quote=value=>value===null?'null':`'${String(value).replaceAll("'","''")}'`;
 const identity=`set local role authenticated;set local request.jwt.claim.role='authenticated';set local request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{')));
 const rpc=async(name,args)=>{
  // Exact allowlist; no arbitrary function or hosted connection is accepted.
  const names=['preview_fulfillment_repack_reconciliation','reconcile_fulfillment_repack_work','preview_fulfillment_package_repack','stage_fulfillment_repack_work','read_fulfillment_repack_work','list_fulfillment_repack_work','complete_fulfillment_repack_work','cancel_untouched_fulfillment_repack_work','report_fulfillment_repack_work_exception'];
  assert.ok(names.includes(name));
  const values=[quote(args.p_owner),quote(args.p_custodian),quote(args.p_location)];
  if(name==='preview_fulfillment_repack_reconciliation')values.push(quote(args.p_work),String(args.p_expected_version),`${quote(JSON.stringify(args.p_counts))}::jsonb`);
  else if(name==='reconcile_fulfillment_repack_work')values.push(quote(args.p_work),String(args.p_expected_version),quote(args.p_expected_updated_at),String(args.p_expected_balance_version),`${quote(JSON.stringify(args.p_data))}::jsonb`,quote(args.p_request));
  else if(name==='preview_fulfillment_package_repack')values.push(quote(args.p_batch),String(args.p_package_count),String(args.p_target_size),String(args.p_target_count));
  else if(name==='stage_fulfillment_repack_work')values.push(quote(args.p_batch),quote(args.p_expected_updated_at),String(args.p_expected_balance_version),`${quote(JSON.stringify(args.p_data))}::jsonb`,quote(args.p_request));
  else if(name.startsWith('list_'))values.push('null','null');
  else {values.push(quote(args.p_work));if(!name.startsWith('read_'))values.push(String(args.p_expected_version),`${quote(JSON.stringify(args.p_data))}::jsonb`,quote(args.p_request));}
  try{return {data:parse(await adapter.exec(`begin;${identity}select public.${name}(${values.join(',')});commit;`)),error:null};}
  catch(error){return {data:null,error:{code:error.code,message:error.message}};}
 };
 const contracts=loadProduction('lib/fulfillment-inventory/repack-work-contracts.ts');
 const calls=[],invalidations=[];
 const {reviewRepackWorkAction}=loadProduction('app/(fulfillment)/fulfillment/repack-work/actions.ts',{
  '@/lib/fulfillment-operations/data':{getFulfillmentSession:async()=>({user:{id:actor},client:{rpc:async(name,args)=>{calls.push(name);return rpc(name,args);}}})},
  'next/cache':{revalidatePath:path=>invalidations.push(path)}});
 const refs=JSON.parse((await adapter.exec(`select jsonb_object_agg(r.receiving_reference,w.id) from app_private.fulfillment_repack_work w join app_private.fulfillment_package_receipts r on r.id=w.source_receipt_id;`)).trim());
 const args=work=>({p_owner:owner,p_custodian:null,p_location:location,p_work:work});
 const read=async ref=>{const result=await rpc('read_fulfillment_repack_work',args(refs[ref]));assert.equal(result.error,null);return contracts.RepackWorkSchema.parse(result.data);};
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;};
 for(const ref of ['TEN','TWELVE','FULL','CANCELLED'])eq((await read(ref)).status,ref==='CANCELLED'?'cancelled':'completed');
 eq(contracts.unchangedWork(await read('HOLD')),false);eq(contracts.unchangedWork(await read('RECALL')),false);
 const list=await rpc('list_fulfillment_repack_work',args(null));eq(list.error,null);eq(contracts.RepackWorkListSchema.safeParse(list.data).success,true);
 for(const [operation,ref] of [['complete','RACE-SAME'],['cancel','RACE-CANCEL'],['report','RACE-HANDOFF']]) {
  const work=await read(ref);eq(contracts.unchangedWork(work),true);
  const fields={ownerTenantId:owner,custodianProviderId:'',locationId:location,workId:work.work_id,expectedVersion:'1',requestId:randomUUID(),snapshot:JSON.stringify(work),operation,
   inspectionReference:`UI-${operation}`,notes:"Synthetic full-count staff evidence, including operator's note",reviewed:'yes',remainingCount:String(work.plan_at_stage.remaining_source_packages),sourceCount:'3',
   ...Object.fromEntries(work.plan_at_stage.outputs.map((o,n)=>[`outputCount${n}`,String(o.package_count)])),
   ...Object.fromEntries(['physicallyRepacked','remainingUntouched','identityChecked','conditionChecked','expiryChecked','goodsUntouched'].map(k=>[k,'yes'])),reason:'interrupted',physicalWorkStarted:'yes'};
  const form=new FormData();for(const [key,value] of Object.entries(fields))form.set(key,value);
  const state=await reviewRepackWorkAction({},form);eq(state.error,undefined,JSON.stringify(state));eq(state.saved?.operation,operation);eq(state.saved.result.replayed,false);
  const replay=await reviewRepackWorkAction({},form);eq(replay.saved?.result.replayed,true,JSON.stringify(replay));
  const current=await read(ref);eq(current.version,2);eq(current.events.length,2);eq(current.status,operation==='complete'?'completed':operation==='cancel'?'cancelled':'staged');
  if(operation==='complete') {
   eq(current.current_source_quantity,2);eq(state.saved.result.conversion.outputs.length,2);
   eq((await adapter.exec(`select count(*) from public.fulfillment_stock_ledger where batch_id='${work.source_batch_id}' and event_type='package_repack_consume';`)).trim(),'1');
   eq((await adapter.exec(`select count(*) from app_private.fulfillment_package_repack_outputs where event_id='${state.saved.result.conversion.repack_event_id}';`)).trim(),'2');
  } else if(operation==='cancel') {eq(current.current_source_quantity,3);eq(current.current_batch_status,'available');}
  else {eq(current.requires_reconciliation,true);eq(current.current_source_quantity,3);eq(current.current_batch_status,'held');}
 }
 eq(invalidations.length,18);eq(calls.filter(n=>n==='read_fulfillment_repack_work').length,6);
 const mocks={'next/cache':{revalidatePath:()=>{}},'@/lib/fulfillment-operations/data':{getFulfillmentSession:async()=>({user:{id:actor},client:{rpc}})}};
 const {previewRepackStage}=loadProduction('lib/fulfillment-inventory/repack-stage.ts',mocks);
 const {stageRepackAction}=loadProduction('app/(fulfillment)/fulfillment/repack-stage/actions.ts',mocks);
 // Reuse only fictional untouched-cancelled source lots from this isolated clone.
 const untouched=await read('RACE-CANCEL-FIRST');
 eq((await rpc('cancel_untouched_fulfillment_repack_work',{...args(untouched.work_id),p_expected_version:1,p_request:randomUUID(),p_data:{source_packages_counted:3,goods_untouched:true,identity_checked:true,condition_checked:true,inspection_reference:'UI-PREPARE',notes:'Synthetic unopened source counted'}})).error,null);
 for(const [ref,packages,target] of [['CANCELLED',1,6],['RACE-CANCEL-FIRST',2,12]]) {
  const source=await read(ref),selection={owner,custodian:null,location,batch:source.source_batch_id,packages,target,targets:1};
  const plan=await previewRepackStage(selection);eq(plan.input_item_count,packages*10);eq(plan.outputs.at(-1).package_count,packages*10-target);
  const form=new FormData();for(const [key,value] of Object.entries({ownerTenantId:owner,custodianProviderId:'',locationId:location,batchId:source.source_batch_id,packageCount:String(packages),targetSize:String(target),targetCount:'1',plan:JSON.stringify(plan),requestId:randomUUID(),operationReference:`ui-stage-${target}`,notes:"Synthetic manager's unopened stock verification",identityChecked:'yes',physicalWorkNotStarted:'yes',wholeBatchAcknowledged:'yes',reviewed:'yes'}))form.set(key,value);
  const state=await stageRepackAction({},form);eq(state.error,undefined,JSON.stringify(state));eq(state.saved?.hold_saved,true);eq(state.saved?.inventory_deducted,false);eq(state.saved?.full_batch_packages_held,3);
  const retry=await stageRepackAction({},form);eq(retry.saved?.replayed,true,JSON.stringify(retry));eq(retry.saved?.work_id,state.saved.work_id);
  const current=await rpc('read_fulfillment_repack_work',args(state.saved.work_id));eq(current.data.current_source_quantity,3);eq(current.data.current_batch_status,'held');eq(current.data.events.length,1);
  eq((await adapter.exec(`select count(*) from public.fulfillment_stock_ledger where batch_id='${source.source_batch_id}' and event_type='package_repack_consume';`)).trim(),'0');
 }
 const recovery=loadProduction('app/(fulfillment)/fulfillment/repack-work/recovery-actions.ts',mocks);
 let lastForm;
 for(const [ref,status,counts] of [['RACE-HANDOFF','held',{1:4,6:1,10:2,12:0}],['RACE-COMPETE','recalled',{1:8,6:0,10:1,12:1}],['RACE-REVOKE','expired',{1:30,6:0,10:0,12:0}]]) {
  let w=await read(ref);
  if(!w.requires_reconciliation)eq((await rpc('report_fulfillment_repack_work_exception',{...args(w.work_id),p_expected_version:1,p_request:randomUUID(),p_data:{reason:'interrupted',physical_work_started:true,incident_reference:'UI-RECOVERY',notes:'Synthetic whole source incident'}})).error,null);
  if(status!=='held')await adapter.exec(`update public.batches set status='${status}' where id='${w.source_batch_id}';`);
  w=await read(ref);const form=new FormData();for(const[key,value]of Object.entries({snapshot:JSON.stringify(w),requestId:randomUUID(),inspectionReference:'UI-RECOVERY-COUNT',notes:"Synthetic manager's whole source count; keep restrictions",allContentsCounted:'yes',identityChecked:'yes',lotIdentityChecked:'yes',restrictionsAcknowledged:'yes',...Object.fromEntries(Object.entries(counts).map(([size,count])=>[`count${size}`,String(count)]))}))form.set(key,value);
  const preview=await recovery.previewRecoveryAction({},form);eq(preview.error,undefined,JSON.stringify(preview));eq(preview.preview.counted_item_count,30);eq(preview.preview.required_hold_status,status);
  eq((await read(ref)).current_source_quantity,3);form.set('preview',JSON.stringify(preview.preview));form.set('reviewed','yes');
  const saved=await recovery.saveRecoveryAction({},form);eq(saved.error,undefined,JSON.stringify(saved));eq(saved.saved.quality_released,false);eq(saved.saved.source_batch_status_at_reconciliation,status);
  const retry=await recovery.saveRecoveryAction({},form);eq(retry.saved?.replayed,true,JSON.stringify(retry));eq(retry.saved?.conversion.repack_event_id,saved.saved.conversion.repack_event_id);
  const current=await read(ref);eq(current.status,'reconciled');eq(current.current_source_quantity,0);eq(current.current_batch_status,status);eq(current.events.length,3);
  eq((await adapter.exec(`select count(*) from public.fulfillment_stock_ledger where batch_id='${w.source_batch_id}' and event_type='package_repack_consume';`)).trim(),'1');
  eq((await adapter.exec(`select count(*) from public.batches b join app_private.fulfillment_package_repack_outputs o on o.batch_id=b.id where o.event_id='${saved.saved.conversion.repack_event_id}' and b.status='${status}' and b.quantity_available=0;`)).trim(),String(saved.saved.conversion.outputs.length));
  lastForm=form;
 }
 await adapter.exec(`update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000001';`);
 const revoked=await recovery.saveRecoveryAction({},lastForm);eq(revoked.saved,undefined);eq(Boolean(revoked.error),true);
 console.log(`Repack work real-RPC application contracts: ${checks} assertions passed.`);return checks;
}
