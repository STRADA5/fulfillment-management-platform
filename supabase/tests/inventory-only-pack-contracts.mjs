import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';

// Only the native runner's new loopback clone. No target/URL or private data.
export async function runInventoryOnlyPackContracts(adapter,here){
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',outsider='cb100000-0000-4000-8000-000000000003',location='cb400000-0000-4000-8000-000000000001',membership=randomUUID();
 const identity=(user=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const quote=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`,parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;};
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 await adapter.exec(`update public.tenants set status='active' where id='${owner}';
  update app_private.organization_pricing_settings set mode='standard' where tenant_id='${owner}';
  update public.fulfillment_provider_accounts set status='active' where id='cb900000-0000-4000-8000-000000000001';
  update public.bulk_buyer_accounts set fulfillment_location_id='${location}',shipping_cents=0,tax_basis_points=0 where tenant_id='${owner}';
  insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by) values('${membership}','${owner}','${actor}','client_owner','${actor}');
  insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by) values('${location}','client','${membership}','manager','${actor}');`);
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`);
 const input=(family,packs=[{units_per_pack:1,inventory_only:true},...[6,10,12].map(n=>({units_per_pack:n,price_cents:n*100}))])=>({name:'Synthetic '+family,slug:'synthetic-'+family.toLowerCase(),family_code:family,classification:'cosmetic',requires_age_gate:false,packs});
 const draftCall=(data,key=randomUUID())=>`select public.create_fulfillment_product_draft('${owner}',${quote(data)},'${key}');`;
 const draft=async data=>parse(await adapter.exec(`${identity()}${draftCall(data)}`));
 const review={reference:'SYNTHETIC-POLICY',notes:'Exact sale packs and unpriced inventory-only singles reviewed',identity_checked:true,prices_checked:true,compliance_checked:true};
 const pubRead=async product=>parse(await adapter.exec(`${identity()}select public.read_fulfillment_product_publication('${owner}','${product}');`));
 const pubCall=(product,snapshot,key=randomUUID())=>`select public.mark_fulfillment_product_catalog_ready('${owner}','${product}',${quote(snapshot)},${quote(review)},'${key}');`;
 eq(await scalar(`select count(*) from app_private.fulfillment_variant_packs where inventory_only;`),'0');
 for(const role of ['anon','authenticated','service_role'])eq(await scalar(`select has_function_privilege('${role}','app_private.guard_inventory_only_pack()','EXECUTE');`),'false');
 eq(await scalar(`select has_table_privilege('authenticated','app_private.fulfillment_variant_packs','INSERT,UPDATE,DELETE');`),'false');
 for(const pack of [{units_per_pack:1,inventory_only:'true'},{units_per_pack:1,inventory_only:null},{units_per_pack:1,inventory_only:true,price_cents:0},{units_per_pack:1,inventory_only:true,price_cents:100},
  {units_per_pack:1,inventory_only:true,price_cents:null},{units_per_pack:1,inventory_only:false},{inventory_only:true},{units_per_pack:2,inventory_only:true},{units_per_pack:1,inventory_only:true,visible:true}])
  await deny(`${identity()}${draftCall(input('INVALID',[pack]))}`,/fulfillment_product_input_invalid/);
 eq(await scalar(`select count(*) from public.products where tenant_id='${owner}' and slug='synthetic-invalid';`),'0');
 await deny(`${identity(outsider)}${draftCall(input('DENIED'))}`,/42501/);
 const key=randomUUID(),data=input('INVENTORYONLY'),created=parse(await adapter.exec(`${identity()}${draftCall(data,key)}`));
 const single=created.variants.find(p=>p.units_per_pack===1),six=created.variants.find(p=>p.units_per_pack===6),ten=created.variants.find(p=>p.units_per_pack===10);
 eq(single.inventory_only,true);eq(single.price_cents,0);eq(single.status,'hidden');eq(six.inventory_only,undefined);
 const replay=parse(await adapter.exec(`${identity()}${draftCall(data,key)}`));eq(replay.product_id,created.product_id);eq(replay.replayed,true);deep(replay.variants,created.variants);
 await deny(`${identity()}${draftCall({...data,packs:data.packs.map(p=>p.units_per_pack===1?{units_per_pack:1,price_cents:0}:p)},key)}`,/fulfillment_request_conflict/);
 eq(await scalar(`select count(*) from app_private.fulfillment_product_events where product_id='${created.product_id}';`),'1');
 const savedInput=parse(await adapter.exec(`select details->'input' from app_private.fulfillment_product_events where product_id='${created.product_id}';`));
 deep(savedInput.packs[0],{units_per_pack:1,inventory_only:true});
 const setup=parse(await adapter.exec(`${identity()}select public.read_fulfillment_product_setup('${owner}',1);`));
 eq(setup.products.find(p=>p.product_id===created.product_id).variants.find(p=>p.variant_id===single.variant_id).inventory_only,true);
 for(const patch of ["status='active'","public_visible=true","price_cents=1"])
  await deny(`update public.product_variants set ${patch} where id='${single.variant_id}';`,/inventory_only_not_for_sale/);
 await deny(`update app_private.fulfillment_variant_packs set inventory_only=false where variant_id='${single.variant_id}';`,/immutable/);
 await deny(`delete from app_private.fulfillment_variant_packs where variant_id='${single.variant_id}';`,/immutable/);
 // Standard publication reviews all designations, but activates only sale packs.
 const snapshot=await pubRead(created.product_id);eq(snapshot.pricing_mode,'standard');eq(snapshot.packs.length,4);
 for(const p of snapshot.packs)eq(p.inventory_only,p.units_per_pack===1);
 const {ProductPublicationSnapshotSchema}=loadProduction('lib/fulfillment-inventory/product-publication-contracts.ts');
 eq(ProductPublicationSnapshotSchema.safeParse(snapshot).success,true,'typed staff policy preserves sale and inventory-only designations');
 await deny(`update public.products set status='active',public_visible=true where id='${created.product_id}';`,/inventory_publication_review_required/);
 const changed=structuredClone(snapshot);delete changed.packs.find(p=>p.units_per_pack===1).inventory_only;
 await deny(`${identity()}${pubCall(created.product_id,changed)}`,/fulfillment_publication_changed/);
 const pubKey=randomUUID(),sameCall=pubCall(created.product_id,snapshot,pubKey);
 const same=await Promise.all([adapter.spawnSql(`${identity()}${sameCall}`).done,adapter.spawnSql(`${identity()}${sameCall}`).done]);
 for(const result of same)eq(result.status,0,result.stderr);
 const published=parse(same[0].stdout);eq(parse(same[1].stdout).publication_event_id,published.publication_event_id);
 eq(published.status,'product_catalog_ready');eq(parse(await adapter.exec(`${identity()}${pubCall(created.product_id,snapshot,pubKey)}`)).publication_event_id,published.publication_event_id);
 eq(await scalar(`select status||':'||public_visible||':'||price_cents from public.product_variants where id='${single.variant_id}';`),'hidden:false:0');
 eq(await scalar(`select count(*) from public.product_variants where product_id='${created.product_id}' and status='active' and public_visible;`),'3');
 eq(await scalar(`select count(*) from public.batches where product_id='${created.product_id}';`),'0');
 const evidence=parse(await adapter.exec(`${identity()}select public.read_fulfillment_product_publication_event('${owner}','${published.publication_event_id}');`));deep(evidence.snapshot,snapshot);
 eq(await scalar(`select count(*) from app_private.fulfillment_product_publication_events where product_id='${created.product_id}';`),'1');
 await deny(`insert into app_private.fulfillment_pack_tier_price_events(variant_id) values('${single.variant_id}');`,/inventory_only_not_for_sale/);
 // Failure at the final success receipt rolls back selective visibility and proof.
 const failed=await draft(input('ROLLBACKONLY')),failedSnapshot=await pubRead(failed.product_id),failedKey=randomUUID();
 await adapter.exec(`create function public.synthetic_inventory_receipt_failure() returns trigger language plpgsql as $$begin
  if new.action='product_catalog_ready' then raise exception 'synthetic_inventory_receipt_failure' using errcode='23514';end if;return new;end$$;
  create trigger synthetic_inventory_receipt_failure before insert on public.fulfillment_access_request_receipts for each row execute function public.synthetic_inventory_receipt_failure();`);
 await deny(`${identity()}${pubCall(failed.product_id,failedSnapshot,failedKey)}`,/synthetic_inventory_receipt_failure/);
 eq(await scalar(`select status||':'||public_visible from public.products where id='${failed.product_id}';`),'draft:false');
 eq(await scalar(`select count(*) from public.product_variants where product_id='${failed.product_id}' and status='hidden' and not public_visible;`),'4');
 eq(await scalar(`select count(*) from app_private.fulfillment_product_publication_events where product_id='${failed.product_id}';`),'0');
 eq(await scalar(`select count(*) from public.fulfillment_access_request_receipts where request_id='${failedKey}';`),'0');
 await adapter.exec('drop trigger synthetic_inventory_receipt_failure on public.fulfillment_access_request_receipts;drop function public.synthetic_inventory_receipt_failure();');
 const inventoryDraft=await draft(input('ONLYSTOCK',[{units_per_pack:1,inventory_only:true}]));
 await deny(`${identity()}select public.read_fulfillment_product_publication('${owner}','${inventoryDraft.product_id}');`,/initial_draft_required/);
 // Omitted/false designation preserves the previous JSON and standard behavior.
 const old=await draft(input('OLDSEMANTICS',[{units_per_pack:6,price_cents:100,inventory_only:false}])),oldSnapshot=await pubRead(old.product_id);
 eq(old.variants[0].inventory_only,undefined);eq('inventory_only' in oldSnapshot.packs[0],false);eq(ProductPublicationSnapshotSchema.safeParse(oldSnapshot).success,true);
 // Receive and quality-review inventory-only singles without making them goods for sale.
 const receive=async(pack,reference,count)=>parse(await adapter.exec(`${identity()}select public.receive_fulfillment_product_packages('${owner}',null,'${location}',${quote({variant_id:pack.variant_id,receiving_reference:reference,supplier_lot_number:'SYNTHETIC-SAME-LOT',package_count:count,manufactured_at:'2025-01-01',expires_at:'2099-12-31'})},gen_random_uuid());`));
 const release=async(receipt,count)=>{const stamp=await scalar(`select updated_at::text from public.batches where id='${receipt.batch_id}';`);return parse(await adapter.exec(`${identity()}select public.review_fulfillment_package_quality('${owner}',null,'${location}','${receipt.receipt_id}','${stamp}',${quote({decision:'release',package_count:count,inspection_reference:'SYNTHETIC-QUALITY',review_notes:'Fictional full source review',identity_checked:true,condition_checked:true,expiry_checked:true})},gen_random_uuid());`));};
 const singleReceipt=await receive(single,'INVENTORY-SINGLES',4);eq(singleReceipt.item_count,4);await release(singleReceipt,4);
 eq(await scalar(`select quantity_available from public.batches where id='${singleReceipt.batch_id}';`),'4');
 const catalog={account_id:account,variant_id:single.variant_id,batch_id:singleReceipt.batch_id,unit_price_cents:123,minimum_quantity:1,quantity_increment:1,maximum_quantity:4,price_tiers:[],active:true};
 await deny(`${identity()}select public.configure_bulk_buyer_catalog('${owner}',${quote(catalog)});`,/fulfillment_reviewed_catalog_confirmation_required/);
 await deny(`insert into public.bulk_buyer_catalog(tenant_id,account_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity) values('${owner}','${account}','${single.variant_id}','${singleReceipt.batch_id}',123,1,1,4);`,/inventory_only_not_for_sale/);
 const portal=parse(await adapter.exec(`${identity(buyer)}select public.read_bulk_buyer_portal('customer-test','${account}');`));eq(portal.catalog.some(p=>p.variant_id===single.variant_id),false);
 await deny(`${identity(buyer)}select public.submit_bulk_buyer_order(gen_random_uuid(),'${account}',${quote([{variant_id:single.variant_id,batch_id:singleReceipt.batch_id,quantity:1}])},123);`,/bulk_buyer_catalog_item_unavailable|bulk_buyer_stock_or_quantity_invalid|bulk_buyer_catalog/);
 for(const table of ['order_items','pos_quote_lines','pos_sale_lines'])
  await deny(`insert into public.${table}(variant_id) values('${single.variant_id}');`,/inventory_only_not_for_sale/);
 for(const table of ['order_items','pos_quote_lines','pos_sale_lines'])
  await deny(`insert into public.${table}(variant_id,batch_id) values('${six.variant_id}','${singleReceipt.batch_id}');`,/inventory_only_stock_not_for_sale/);
 await deny(`insert into public.order_items(batch_id) values('${singleReceipt.batch_id}');`,/inventory_only_stock_not_for_sale/);
 await deny(`insert into public.bulk_buyer_catalog(tenant_id,account_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity) values('${owner}','${account}','${six.variant_id}','${singleReceipt.batch_id}',123,1,1,4);`,/inventory_only_stock_not_for_sale/);
 eq(await scalar(`select quantity_available from public.batches where id='${singleReceipt.batch_id}';`),'4');
 // Both owner examples create conserved, quarantined unpriced single outputs.
 for(const [packages,target,leftovers] of [[1,6,4],[2,12,8]]){
  const receipt=await receive(ten,`REPACK-${target}`,packages);await release(receipt,packages);
  const preview=parse(await adapter.exec(`${identity()}select public.preview_fulfillment_package_repack('${owner}',null,'${location}','${receipt.batch_id}',${packages},${target},1);`));
  eq(preview.input_item_count,packages*10);eq(preview.outputs.find(p=>p.units_per_pack===1).package_count,leftovers);
  const staged=parse(await adapter.exec(`${identity()}select public.stage_fulfillment_repack_work('${owner}',null,'${location}','${receipt.batch_id}','${preview.source.batch_updated_at}',${preview.source.balance_version},${quote({package_count:packages,target_size:target,target_count:1,operation_reference:`SYNTHETIC-INVENTORY-${target}`,notes:'Fictional unopened whole-source hold',identity_checked:true,physical_work_not_started:true})},gen_random_uuid());`));
  const completeData={remaining_source_packages_counted:0,outputs_counted:staged.plan_at_stage.outputs.map(p=>({variant_id:p.variant_id,package_count:p.package_count})),physically_repacked:true,remaining_packages_untouched:true,identity_checked:true,condition_checked:true,expiry_checked:true,inspection_reference:'SYNTHETIC-CONSERVATION',notes:'All exact output packages physically counted in fictional rehearsal'};
  const completeKey=randomUUID(),completeCall=`select public.complete_fulfillment_repack_work('${owner}',null,'${location}','${staged.work_id}',1,${quote(completeData)},'${completeKey}');`;
  const completed=parse(await adapter.exec(`${identity()}${completeCall}`)),replayed=parse(await adapter.exec(`${identity()}${completeCall}`));
  eq(replayed.work_id,completed.work_id);eq(replayed.replayed,true);
  const output=completed.conversion.outputs.find(p=>p.units_per_pack===1);eq(output.variant_id,single.variant_id);eq(output.package_count,leftovers);eq(output.item_count,leftovers);
  eq(await scalar(`select status||':'||quantity_received||':'||quantity_available from public.batches where id='${output.batch_id}';`),`quarantined:${leftovers}:0`);
  eq(await scalar(`select manufactured_at::date||':'||expires_at::date from public.batches where id='${output.batch_id}';`),'2025-01-01:2099-12-31');
  eq(await scalar(`select quantity_available from public.batches where id='${receipt.batch_id}';`),'0');
  eq(await scalar(`select count(*) from public.fulfillment_stock_ledger where batch_id='${receipt.batch_id}' and event_type='package_repack_consume';`),'1');
 }
 // Organization-tier publication requires prices only for the sale offerings.
 await adapter.exec(`update app_private.organization_pricing_settings set mode='organization_tier' where tenant_id='${owner}';`);
 const tier=await draft(input('INVENTORYTIER'));
 const tierSingle=tier.variants.find(p=>p.units_per_pack===1);
 await deny(`${identity()}select public.read_fulfillment_pack_tier_price_review('${owner}','${tierSingle.variant_id}');`,/inventory_only_not_for_sale/);
 for(const pack of tier.variants.filter(p=>!p.inventory_only)){
  const priceSnapshot=parse(await adapter.exec(`${identity()}select public.read_fulfillment_pack_tier_price_review('${owner}','${pack.variant_id}');`));
  await adapter.exec(`${identity()}select public.approve_fulfillment_pack_tier_price('${owner}','${pack.variant_id}',${quote(priceSnapshot)},${quote({tier_2:{unit_price_cents:pack.units_per_pack*117,minimum_quantity:5,quantity_increment:5,maximum_quantity:25},tier_3:null})},'{"reference":"SYNTHETIC-INVENTORY-TIER","notes":"Only actual sale offerings supplied with fictional prices","identity_checked":true,"prices_checked":true,"package_rules_checked":true}',gen_random_uuid());`);
 }
 const tierSnapshot=await pubRead(tier.product_id);eq(tierSnapshot.packs.find(p=>p.inventory_only).approved_pack_pricing,undefined);
 for(const pack of tierSnapshot.packs.filter(p=>!p.inventory_only))eq(pack.approved_pack_pricing.tier_3,null);
 await adapter.exec(`${identity()}${pubCall(tier.product_id,tierSnapshot)}`);
 eq(await scalar(`select status||':'||public_visible from public.product_variants where id='${tierSingle.variant_id}';`),'hidden:false');
 eq(await scalar(`select count(*) from app_private.fulfillment_pack_tier_price_events where variant_id='${tierSingle.variant_id}';`),'0');
 // Actual production draft/read/label/publication actions against these RPCs.
 const invalidations=[];let corruptDraft=true,revokeProof=false;
 const session=async()=>({user:{id:actor},client:{rpc:async(name,args)=>{
  try{
   if(name==='create_fulfillment_product_draft'){
    eq(args.p_tenant,owner);const data=parse(await adapter.exec(`${identity()}${draftCall(args.p_data,args.p_request)}`));
    if(corruptDraft){corruptDraft=false;return {data:null};}return {data};
   }
   if(name==='read_fulfillment_product_setup')return {data:parse(await adapter.exec(`${identity()}select public.read_fulfillment_product_setup('${owner}',${args.p_page});`))};
   if(name==='read_fulfillment_product_publication')return {data:await pubRead(args.p_product)};
   if(name==='mark_fulfillment_product_catalog_ready')return {data:parse(await adapter.exec(`${identity()}select public.mark_fulfillment_product_catalog_ready('${owner}','${args.p_product}',${quote(args.p_snapshot)},${quote(args.p_review)},'${args.p_request}');`))};
   eq(name,'read_fulfillment_product_publication_event');
   if(revokeProof){revokeProof=false;await adapter.exec(`update public.fulfillment_client_members set status='disabled' where id='${membership}';`);}
   return {data:parse(await adapter.exec(`${identity()}select public.read_fulfillment_product_publication_event('${owner}','${args.p_event}');`))};
  }catch(error){return {data:null,error:{code:error.code,message:error.message}};}
 }}});
 const mocks={'@/lib/fulfillment-operations/data':{getFulfillmentSession:session},'next/cache':{revalidatePath:p=>invalidations.push(p)}};
 const draftAction=loadProduction('app/(fulfillment)/fulfillment/products/actions.ts',mocks),productReader=loadProduction('lib/fulfillment-inventory/product-setup.ts',mocks),labelReader=loadProduction('lib/fulfillment-inventory/sku-labels.ts',mocks);
 const {retainProductDraftUncertainty}=loadProduction('lib/fulfillment-inventory/product-setup-contracts.ts');
 const form=new FormData();for(const[k,v]of Object.entries({tenantId:owner,requestId:randomUUID(),name:'Synthetic inventory UI',familyCode:'INVENTORYUI',classification:'cosmetic',ageGate:'not-required',complianceSummary:'Fictional mixed-policy review',saleMode_1:'inventory'}))form.set(k,v);
 for(const size of [1,6,10,12]){form.append('packSize',String(size));if(size!==1){form.set(`saleMode_${size}`,'sale');form.set(`price_${size}`,`${size}.00`);}}
 const uncertain=await draftAction.createProductDraftAction({},form);eq(uncertain.uncertain,true);eq(uncertain.saved,undefined);eq(invalidations.length,0);
 await adapter.exec(`update public.fulfillment_client_members set status='disabled' where id='${membership}';`);
 const deniedRetry=retainProductDraftUncertainty(uncertain,await draftAction.createProductDraftAction({},form));eq(deniedRetry.uncertain,true);eq(deniedRetry.saved,undefined);eq(invalidations.length,0);
 await adapter.exec(`update public.fulfillment_client_members set status='active' where id='${membership}';`);
 const recovered=await draftAction.createProductDraftAction({},form);ok(recovered.saved,recovered.error);eq(recovered.saved.replayed,true);eq(invalidations.length,1);
 eq(recovered.saved.variants.find(p=>p.units_per_pack===1).inventory_only,true);
 eq(await scalar(`select count(*) from app_private.fulfillment_product_events where product_id='${recovered.saved.product_id}';`),'1');
 const typedSetup=await productReader.readProductSetup(owner),typedProduct=typedSetup.products.find(p=>p.product_id===recovered.saved.product_id);eq(typedProduct.variants.find(p=>p.units_per_pack===1).inventory_only,true);
 const label=(await labelReader.readSkuLabels(owner)).labels.find(p=>p.product_id===recovered.saved.product_id&&p.units_per_pack===1);eq(label.inventory_only,true);eq(label.price_cents,undefined);eq(label.barcode.payload,'INVENTORYUI-S1');
 for(const pack of recovered.saved.variants.filter(p=>!p.inventory_only)){
  const priceSnapshot=parse(await adapter.exec(`${identity()}select public.read_fulfillment_pack_tier_price_review('${owner}','${pack.variant_id}');`));
  await adapter.exec(`${identity()}select public.approve_fulfillment_pack_tier_price('${owner}','${pack.variant_id}',${quote(priceSnapshot)},${quote({tier_2:{unit_price_cents:pack.units_per_pack*117,minimum_quantity:5,quantity_increment:5,maximum_quantity:25},tier_3:null})},'{"reference":"SYNTHETIC-UI-TIERS","notes":"Explicit fictional sale offerings only","identity_checked":true,"prices_checked":true,"package_rules_checked":true}',gen_random_uuid());`);
 }
 const publicationReader=loadProduction('lib/fulfillment-inventory/product-publication.ts',mocks),publicationAction=loadProduction('app/(fulfillment)/fulfillment/products/publication/actions.ts',mocks);
 const typed=await publicationReader.readProductPublication(owner,recovered.saved.product_id);eq(typed.packs.find(p=>p.inventory_only).approved_pack_pricing,undefined);
 const pubForm=new FormData();for(const[k,v]of Object.entries({ownerTenantId:owner,productId:recovered.saved.product_id,requestId:randomUUID(),snapshot:JSON.stringify(typed),reference:'SYNTHETIC-MIXED-PUBLICATION',notes:'Exact sale packs and hidden Single designation',identityChecked:'yes',pricesChecked:'yes',complianceChecked:'yes',reviewed:'yes'}))pubForm.set(k,v);
 revokeProof=true;const initial=await publicationAction.markProductCatalogReadyAction({},pubForm);eq(initial.uncertain,true);eq(initial.saved,undefined);eq(invalidations.length,1);
 await adapter.exec(`update public.fulfillment_client_members set status='active' where id='${membership}';`);
 const final=await publicationAction.markProductCatalogReadyAction({},pubForm);ok(final.saved,final.error);eq(final.saved.replayed,true);eq(invalidations.length,5);
 eq(final.saved.snapshot.packs.find(p=>p.inventory_only).price_cents,0);eq(await scalar(`select count(*) from public.product_variants where product_id='${recovered.saved.product_id}' and status='active' and public_visible;`),'3');
 eq(await scalar(`select count(*) from public.product_variants where product_id='${recovered.saved.product_id}' and status='hidden' and not public_visible;`),'1');
 eq(await scalar(`select count(*) from public.batches where product_id='${recovered.saved.product_id}';`),'0');
 // Current authorization still applies to new work and historical replay.
 await adapter.exec(`update public.fulfillment_client_members set status='disabled' where id='${membership}';`);
 await deny(`${identity()}${draftCall(data,key)}`,/42501/);
 await deny(`${identity()}${pubCall(created.product_id,snapshot,pubKey)}`,/42501/);
 console.log(`Inventory-only packs: ${checks} declaration/publication/receiving/conservation/no-sale/authority assertions passed.`);
 return checks;
}
