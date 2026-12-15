import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';

// Called only with the native runner's fresh loopback clone, never a URL.
export async function runPackTierPriceContracts(adapter) {
 const id=n=>`ed000000-0000-4000-8000-${String(n).padStart(12,'0')}`,owner=id(1),actor=id(2),viewer=id(3);
 const identity=(user=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const quote=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`,parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{')));
 const scalar=async sql=>(await adapter.exec(sql)).trim();let checks=0;
 const eq=(...v)=>{assert.equal(...v);checks++;},deep=(...v)=>{assert.deepEqual(...v);checks++;};
 const denied=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 await adapter.exec(`insert into auth.users(id,email,email_confirmed_at) values('${actor}','tier-owner@example.test',now()),('${viewer}','tier-viewer@example.test',now());
  insert into public.profiles(id,email) select id,email from auth.users where id in('${actor}','${viewer}');
  insert into public.tenants(id,name,slug,support_email) values('${owner}','Synthetic pack tier prices','synthetic-pack-tier','tier-owner@example.test');
  insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values('${owner}','${actor}','owner','active','tenant'),('${owner}','${viewer}','admin','active','tenant');
  insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by) values('${owner}','${actor}');
  insert into public.fulfillment_client_members(client_tenant_id,user_id,role,status,created_by) values('${owner}','${actor}','client_owner','active','${actor}'),('${owner}','${viewer}','viewer','active','${actor}');`);
 const draft=async family=>parse(await adapter.exec(`${identity()}select public.create_fulfillment_product_draft('${owner}',${quote({name:'Synthetic '+family,slug:'synthetic-'+family.toLowerCase(),family_code:family,classification:'cosmetic',requires_age_gate:false,packs:[1,6,10,12].map(size=>({units_per_pack:size,price_cents:size*100}))})},'${randomUUID()}');`));
 const product=await draft('TIERPACK'),packs=product.variants;
 const read=async variant=>parse(await adapter.exec(`${identity()}select public.read_fulfillment_pack_tier_price_review('${owner}','${variant}');`));
 const review={reference:'SYNTHETIC-TIER-ONLY',notes:'Fictional exact pack prices, no Tier 3 supplied',identity_checked:true,prices_checked:true,package_rules_checked:true};
 const terms=size=>({tier_2:{unit_price_cents:size*117,minimum_quantity:5,quantity_increment:5,maximum_quantity:100},tier_3:null});
 const call=(variant,snapshot,key,prices=terms(6),inspection=review)=>`select public.approve_fulfillment_pack_tier_price('${owner}','${variant}',${quote(snapshot)},${quote(prices)},${quote(inspection)},'${key}');`;
 for(const signature of ['read_fulfillment_pack_tier_price_review(uuid,uuid)','approve_fulfillment_pack_tier_price(uuid,uuid,jsonb,jsonb,jsonb,uuid)','read_fulfillment_pack_tier_price_event(uuid,uuid)'])
  for(const role of ['anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','public.${signature}','EXECUTE');`),'false');
 for(const role of ['authenticated','anon','service_role'])eq(await scalar(`select has_table_privilege('${role}','app_private.fulfillment_pack_tier_price_events','SELECT,INSERT,UPDATE,DELETE');`),'false');
 eq(await scalar(`select has_function_privilege('authenticated','app_private.pack_tier_price_snapshot(uuid,uuid,boolean)','EXECUTE');`),'false');
 await denied(`${identity()}select public.read_fulfillment_pack_tier_price_review('${owner}','${packs[0].variant_id}');`,/pos_pricing_setup_required/);
 await adapter.exec(`insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) values('${owner}','standard','${actor}','synthetic prior pricing approval');`);
 await denied(`${identity()}select public.read_fulfillment_pack_tier_price_review('${owner}','${packs[0].variant_id}');`,/pack_tier_mode_required/);
 await adapter.exec(`update app_private.organization_pricing_settings set mode='organization_tier' where tenant_id='${owner}';`);
 await denied(`${identity(viewer)}select public.read_fulfillment_pack_tier_price_review('${owner}','${packs[0].variant_id}');`,/42501/);
 await denied(`${identity()}select public.read_fulfillment_pack_tier_price_review('${id(999)}','${packs[0].variant_id}');`,/42501/);
 const state=()=>scalar(`select jsonb_build_array((select count(*) from public.batches),(select count(*) from public.fulfillment_stock_balances),
  (select count(*) from public.fulfillment_stock_ledger),(select count(*) from public.orders),(select count(*) from public.bulk_buyer_catalog),
  (select count(*) from public.pos_organization_tier_prices),(select jsonb_agg(to_jsonb(s)) from app_private.organization_pricing_settings s where tenant_id='${owner}'),
  (select jsonb_agg(to_jsonb(v) order by v.id) from public.product_variants v where product_id='${product.product_id}'));
 `);
 const before=await state();let first;
 for(const pack of packs){
  const snapshot=await read(pack.variant_id),key=randomUUID(),prices=terms(pack.units_per_pack);
  eq(snapshot.units_per_pack,pack.units_per_pack);eq(snapshot.sku,pack.sku);eq(snapshot.pricing_mode,'organization_tier');
  eq(snapshot.variant_status,'hidden');eq(snapshot.variant_visible,false);eq(/\.\d{6}Z$/.test(snapshot.variant_updated_at),true);
  const result=parse(await adapter.exec(`${identity()}${call(pack.variant_id,snapshot,key,prices)}`));
  eq(result.status,'pack_tier_price_recorded');eq(result.inventory_changed,false);eq(result.catalog_assigned,false);
  eq(result.pricing_settings_changed,false);eq(result.customer_consumption_supported,false);eq(result.terms.tier_3,null);deep(result.terms,prices);
  const replay=parse(await adapter.exec(`${identity()}${call(pack.variant_id,snapshot,key,prices)}`));eq(replay.price_event_id,result.price_event_id);eq(replay.replayed,true);
  const event=parse(await adapter.exec(`${identity()}select public.read_fulfillment_pack_tier_price_event('${owner}','${result.price_event_id}');`));
  deep(event.snapshot,snapshot);deep(event.review,review);deep(event.result,result);eq(event.actor_user_id,actor);eq(event.request_id,key);
  await denied(`${identity()}${call(pack.variant_id,snapshot,key,{...prices,tier_3:prices.tier_2})}`,/fulfillment_request_conflict/);
  await denied(`${identity()}${call(pack.variant_id,snapshot,randomUUID(),prices)}`,/pack_tier_initial_only/);
  if(!first)first={pack,snapshot,key,prices,result};
 }
 eq(await state(),before);eq(await scalar(`select count(*) from app_private.fulfillment_pack_tier_price_events where owner_tenant_id='${owner}';`),'4');
 await denied(`update app_private.fulfillment_pack_tier_price_events set terms='{}' where id='${first.result.price_event_id}';`,/immutable/);
 await denied(`delete from app_private.fulfillment_pack_tier_price_events where id='${first.result.price_event_id}';`,/immutable/);
 await denied(`${identity(viewer)}select public.read_fulfillment_pack_tier_price_event('${owner}','${first.result.price_event_id}');`,/42501/);
 await denied(`${identity()}select public.read_fulfillment_pack_tier_price_event('${owner}','${randomUUID()}');`,/event_denied/);
 const negative=await draft('TIERCHECK'),variant=negative.variants[0].variant_id,snapshot=await read(variant),base=terms(1);
 const badTerms=[{}, {...base,tier_2:null}, {...base,tier_3:0}, {...base,tier_4:base.tier_2},
  {...base,tier_2:{...base.tier_2,unit_price_cents:'117'}}, {...base,tier_2:{...base.tier_2,unit_price_cents:1.1}},
  {...base,tier_2:{...base.tier_2,unit_price_cents:0}}, {...base,tier_2:{...base.tier_2,unit_price_cents:100000001}},
  {...base,tier_2:{...base.tier_2,minimum_quantity:101}}, {...base,tier_2:{...base.tier_2,quantity_increment:0}},
  {...base,tier_2:{...base.tier_2,maximum_quantity:100001}}, {...base,tier_2:{...base.tier_2,price_tiers:[]}},
  {...base,tier_3:{...base.tier_2,unit_price_cents:null}}];
 for(const prices of badTerms)await denied(`${identity()}${call(variant,snapshot,randomUUID(),prices)}`,/terms_invalid/);
 for(const patch of [{identity_checked:false},{prices_checked:'true'},{package_rules_checked:null},{reference:''},{notes:''},{stock_available:true}])
  await denied(`${identity()}${call(variant,snapshot,randomUUID(),base,{...review,...patch})}`,/review_required/);
 eq(await scalar(`select count(*) from app_private.fulfillment_pack_tier_price_events where variant_id='${variant}';`),'0');
 await adapter.exec(`update public.product_variants set price_cents=price_cents+1 where id='${variant}';`);
 await denied(`${identity()}${call(variant,snapshot,randomUUID(),base)}`,/pack_tier_changed/);
 const fresh=await read(variant);
 await adapter.withHeldSql(`select id from public.products where id='${negative.product_id}' for update`,async()=>{
  await denied(`${identity()}${call(variant,fresh,randomUUID(),base)}`,/40001: fulfillment_pack_tier_busy/);
 });
 // Last-write failure rolls back both the approved prices and request evidence.
 await adapter.exec(`create function public.synthetic_reject_pack_tier_receipt() returns trigger language plpgsql as $$begin
  if new.action='pack_tier_price_approved' then raise exception 'synthetic_tier_receipt_failure' using errcode='23514';end if;return new;end$$;
  create trigger synthetic_reject_pack_tier_receipt before insert on public.fulfillment_access_request_receipts for each row execute function public.synthetic_reject_pack_tier_receipt();`);
 const failedKey=randomUUID();await denied(`${identity()}${call(variant,fresh,failedKey,base)}`,/synthetic_tier_receipt_failure/);
 eq(await scalar(`select count(*) from app_private.fulfillment_pack_tier_price_events where variant_id='${variant}';`),'0');
 eq(await scalar(`select count(*) from public.fulfillment_access_request_receipts where request_id='${failedKey}';`),'0');
 await adapter.exec(`drop trigger synthetic_reject_pack_tier_receipt on public.fulfillment_access_request_receipts;drop function public.synthetic_reject_pack_tier_receipt();`);
 const both={...base,tier_3:{...base.tier_2,unit_price_cents:99}},raceKey=randomUUID();
 const results=await Promise.all([adapter.spawnSql(`${identity()}${call(variant,fresh,raceKey,both)}`).done,adapter.spawnSql(`${identity()}${call(variant,fresh,raceKey,both)}`).done]);
 for(const r of results)eq(r.status,0,r.stderr);eq(parse(results[0].stdout).price_event_id,parse(results[1].stdout).price_event_id);
 eq(await scalar(`select count(*) from app_private.fulfillment_pack_tier_price_events where variant_id='${variant}';`),'1');
 eq(parse(results[0].stdout).terms.tier_3.unit_price_cents,99);
 const competingVariant=negative.variants[1].variant_id,competingSnapshot=await read(competingVariant);
 const competing=await Promise.all([1,2].map(()=>adapter.spawnSql(`${identity()}${call(competingVariant,competingSnapshot,randomUUID(),terms(6))}`).done));
 eq(competing.filter(r=>r.status===0).length,1);eq(competing.filter(r=>r.status===1).length,1);
 eq(/pack_tier_(busy|initial_only)/.test(competing.find(r=>r.status===1).stderr),true);
 // Current authorization, including historical replay, is never inherited.
 await adapter.exec(`update public.fulfillment_client_members set status='disabled' where client_tenant_id='${owner}' and user_id='${actor}';`);
 await denied(`${identity()}${call(first.pack.variant_id,first.snapshot,first.key,first.prices)}`,/42501/);
 await denied(`${identity()}select public.read_fulfillment_pack_tier_price_event('${owner}','${first.result.price_event_id}');`,/42501/);
 eq(await scalar(`select count(*) from app_private.fulfillment_pack_tier_price_events where owner_tenant_id='${owner}';`),'6');
 // Actual application read/action/immutable follow-up against these real RPCs.
 await adapter.exec(`update public.fulfillment_client_members set status='active' where client_tenant_id='${owner}' and user_id='${actor}';`);
 const invalidations=[];let denyNextProof=false;
 const session=async()=>({user:{id:actor},client:{rpc:async(name,args)=>{
  try{
   if(name==='read_fulfillment_pack_tier_price_review')return {data:await read(args.p_variant)};
   if(name==='approve_fulfillment_pack_tier_price')return {data:parse(await adapter.exec(`${identity()}select public.approve_fulfillment_pack_tier_price('${owner}','${args.p_variant}',${quote(args.p_snapshot)},${quote(args.p_terms)},${quote(args.p_review)},'${args.p_request}');`))};
   if(name==='read_fulfillment_pack_tier_price_event'){
    if(denyNextProof){denyNextProof=false;await adapter.exec(`update public.fulfillment_client_members set status='disabled' where client_tenant_id='${owner}' and user_id='${actor}';`);}
    return {data:parse(await adapter.exec(`${identity()}select public.read_fulfillment_pack_tier_price_event('${owner}','${args.p_event}');`))};
   }
   if(name==='read_fulfillment_product_publication')return {data:parse(await adapter.exec(`${identity()}select public.read_fulfillment_product_publication('${owner}','${args.p_product}');`))};
   if(name==='mark_fulfillment_product_catalog_ready')return {data:parse(await adapter.exec(`${identity()}select public.mark_fulfillment_product_catalog_ready('${owner}','${args.p_product}',${quote(args.p_snapshot)},${quote(args.p_review)},'${args.p_request}');`))};
   eq(name,'read_fulfillment_product_publication_event');return {data:parse(await adapter.exec(`${identity()}select public.read_fulfillment_product_publication_event('${owner}','${args.p_event}');`))};
  }catch(error){return {data:null,error:{code:error.code,message:error.message}};}
 }}});
 const mocks={'@/lib/fulfillment-operations/data':{getFulfillmentSession:session},'next/cache':{revalidatePath:p=>invalidations.push(p)}};
 const reader=loadProduction('lib/fulfillment-inventory/pack-tier-price.ts',mocks),actions=loadProduction('app/(fulfillment)/fulfillment/products/pricing/actions.ts',mocks);
 const ui=await draft('TIERUI');
 for(const pack of ui.variants){
  const current=await reader.readPackTierPrice(owner,pack.variant_id),form=new FormData(),key=randomUUID(),priced=pack.units_per_pack===12;
  for(const[k,v]of Object.entries({ownerTenantId:owner,variantId:pack.variant_id,requestId:key,snapshot:JSON.stringify(current),tier3Mode:priced?'priced':'unavailable',price2:(pack.units_per_pack*117/100).toFixed(2),minimum2:'5',increment2:'5',maximum2:'25',
   price3:priced?'9.99':'',minimum3:priced?'2':'',increment3:priced?'2':'',maximum3:priced?'8':'',reference:'SYNTHETIC-UI-PRICE',notes:'Exact fictional package policy',identityChecked:'yes',pricesChecked:'yes',packageRulesChecked:'yes',reviewed:'yes'}))form.set(k,v);
  const before=invalidations.length;denyNextProof=pack.units_per_pack===6;let out=await actions.approvePackTierPriceAction({},form);
  if(pack.units_per_pack===6){eq(out.uncertain,true);eq(out.saved,undefined);eq(invalidations.length,before);
   eq(await scalar(`select count(*) from app_private.fulfillment_pack_tier_price_events where variant_id='${pack.variant_id}';`),'1');
   eq((await actions.approvePackTierPriceAction({},form)).saved,undefined);eq(invalidations.length,before);
   await adapter.exec(`update public.fulfillment_client_members set status='active' where client_tenant_id='${owner}' and user_id='${actor}';`);
   out=await actions.approvePackTierPriceAction({},form);eq(out.saved?.replayed,true);
  }
  eq(out.saved?.variant_id,pack.variant_id);eq(out.saved?.terms.tier_2.unit_price_cents,pack.units_per_pack*117);eq(out.saved?.terms.tier_3?.unit_price_cents??null,priced?999:null);eq(invalidations.length,before+5);
  const historical=await reader.readPackTierPriceEvent(owner,pack.variant_id,out.saved.price_event_id);eq(historical.request_id,key);deep(historical.terms,out.saved.terms);
 }
 const publicationReader=loadProduction('lib/fulfillment-inventory/product-publication.ts',mocks),publicationAction=loadProduction('app/(fulfillment)/fulfillment/products/publication/actions.ts',mocks);
 const publication=await publicationReader.readProductPublication(owner,ui.product_id);eq(publication.pricing_mode,'organization_tier');eq(publication.packs.length,4);
 for(const pack of publication.packs){eq(pack.approved_pack_pricing.tier_2.unit_price_cents,pack.units_per_pack*117);eq(pack.approved_pack_pricing.tier_3?.unit_price_cents??null,pack.units_per_pack===12?999:null);}
 const publicationForm=new FormData();for(const[k,v]of Object.entries({ownerTenantId:owner,productId:ui.product_id,requestId:randomUUID(),snapshot:JSON.stringify(publication),reference:'SYNTHETIC-UI-PUBLICATION',notes:'Exact all-pack tier policies reviewed',identityChecked:'yes',pricesChecked:'yes',complianceChecked:'yes',reviewed:'yes'}))publicationForm.set(k,v);
 const prior=invalidations.length,published=await publicationAction.markProductCatalogReadyAction({},publicationForm);eq(published.saved?.product_id,ui.product_id);eq(published.saved?.snapshot.pricing_mode,'organization_tier');eq(invalidations.length,prior+4);
 eq(await scalar(`select count(*) from public.product_variants where product_id='${ui.product_id}' and status='active' and public_visible;`),'4');
 eq(await scalar(`select count(*) from public.batches where product_id='${ui.product_id}';`),'0');
 console.log(`Pack tier pricing: ${checks} exact-pack/optional-Tier-3/authority/immutable/rollback/concurrency/application-proof assertions passed.`);return checks;
}
