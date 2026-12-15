import assert from 'node:assert/strict';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
// Only a fresh runner-created loopback database. No URL/target parameter.
export async function runProductCatalogReadyContracts(adapter) {
 const id=n=>`ef000000-0000-4000-8000-${String(n).padStart(12,'0')}`,owner=id(1),actor=id(2),viewer=id(3);
 const identity=(user=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const quote=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`,parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 let checks=0,n=100;const eq=(...a)=>{assert.equal(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const denied=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 await adapter.exec(`insert into auth.users(id,email,email_confirmed_at) values('${actor}','catalog-owner@example.test',now()),('${viewer}','catalog-viewer@example.test',now());
  insert into public.profiles(id,email) select id,email from auth.users where id in('${actor}','${viewer}');
  insert into public.tenants(id,name,slug,support_email) values('${owner}','Synthetic catalog readiness','synthetic-catalog-ready','catalog-owner@example.test');
  insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values('${owner}','${actor}','owner','active','tenant'),('${owner}','${viewer}','admin','active','tenant');
  insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by) values('${owner}','${actor}');
  insert into public.fulfillment_client_members(client_tenant_id,user_id,role,status,created_by) values('${owner}','${actor}','client_owner','active','${actor}'),('${owner}','${viewer}','viewer','active','${actor}');`);
 for(const signature of ['read_fulfillment_product_publication(uuid,uuid)','mark_fulfillment_product_catalog_ready(uuid,uuid,jsonb,jsonb,uuid)','read_fulfillment_product_publication_event(uuid,uuid)']){
  eq(await scalar(`select has_function_privilege('anon','public.${signature}','EXECUTE');`),'false');eq(await scalar(`select has_function_privilege('service_role','public.${signature}','EXECUTE');`),'false');
 }
 eq(await scalar(`select has_table_privilege('authenticated','app_private.fulfillment_product_publication_events','SELECT,INSERT,UPDATE,DELETE');`),'false');
 eq(await scalar(`select has_function_privilege('authenticated','app_private.product_publication_snapshot(uuid,uuid,boolean)','EXECUTE');`),'false');
 const draft=async(family,price=100)=>parse(await adapter.exec(`${identity()}select public.create_fulfillment_product_draft('${owner}',${quote({name:'Synthetic '+family,slug:'synthetic-'+family.toLowerCase(),family_code:family,classification:'cosmetic',requires_age_gate:true,compliance_summary:'Synthetic review only',packs:[1,6,10,12].map(size=>({units_per_pack:size,price_cents:price*size}))})},'${id(++n)}');`)).product_id;
 const read=async product=>parse(await adapter.exec(`${identity()}select public.read_fulfillment_product_publication('${owner}','${product}');`));
 const review={reference:'SYNTHETIC-REVIEW',notes:'Fictional identity, pack pricing and classification review',identity_checked:true,prices_checked:true,compliance_checked:true};
 const call=(product,snapshot,key,inspection=review)=>`select public.mark_fulfillment_product_catalog_ready('${owner}','${product}',${quote(snapshot)},${quote(inspection)},'${key}');`;
 const product=await draft('READY');
 await denied(`${identity()}select public.read_fulfillment_product_publication('${owner}','${product}');`,/pos_pricing_setup_required/);
 eq(await scalar(`select count(*) from app_private.organization_pricing_settings where tenant_id='${owner}';`),'0');
 await adapter.exec(`insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) values('${owner}','standard','${actor}','synthetic only');`);
 await denied(`${identity(viewer)}select public.read_fulfillment_product_publication('${owner}','${product}');`,/42501/);
 await denied(`${identity()}select public.read_fulfillment_product_publication('${owner}','${id(99)}');`,/initial_draft_required/);
 const snapshot=await read(product);eq(snapshot.owner_tenant_id,owner);eq(snapshot.product_id,product);eq(snapshot.packs.length,4);
 eq(snapshot.status,'draft');eq(snapshot.public_visible,false);eq(snapshot.pricing_mode,'standard');ok(/\.\d{6}Z$/.test(snapshot.product_updated_at));
 for(const pack of snapshot.packs){eq(pack.sku,pack.units_per_pack===1?'READY-S1':`READY-K${pack.units_per_pack}`);eq(pack.public_visible,false);}
 for(const patch of [{identity_checked:false},{prices_checked:null},{compliance_checked:'true'},{reference:''},{notes:''},{inventory_changed:true}])await denied(`${identity()}${call(product,snapshot,id(++n),{...review,...patch})}`,/review_required/);
 const state=()=>scalar(`select jsonb_build_array((select count(*) from public.batches),(select count(*) from public.fulfillment_stock_balances),(select count(*) from public.fulfillment_stock_ledger),
  (select count(*) from public.orders),(select count(*) from public.bulk_buyer_catalog),(select jsonb_agg(to_jsonb(s)) from app_private.organization_pricing_settings s where tenant_id='${owner}'));`);
 const before=await state(),key=id(++n),first=parse(await adapter.exec(`${identity()}${call(product,snapshot,key)}`));
 eq(first.status,'product_catalog_ready');eq(first.snapshot.product_id,product);eq(first.inventory_changed,false);eq(first.catalog_assigned,false);eq(first.pricing_settings_changed,false);eq(first.actor_user_id,actor);
 eq(await scalar(`select status||':'||public_visible from public.products where id='${product}';`),'active:true');
 eq(await scalar(`select count(*) from public.product_variants where product_id='${product}' and status='active' and public_visible;`),'4');
 eq(await scalar(`select count(*) from public.product_variants where product_id='${product}' and price_cents<>100*(select units_per_pack from app_private.fulfillment_variant_packs p where p.variant_id=product_variants.id);`),'0');
 const replay=parse(await adapter.exec(`${identity()}${call(product,snapshot,key)}`));eq(replay.publication_event_id,first.publication_event_id);eq(replay.replayed,true);
 const event=parse(await adapter.exec(`${identity()}select public.read_fulfillment_product_publication_event('${owner}','${first.publication_event_id}');`));
 eq(event.request_id,key);eq(event.actor_user_id,actor);assert.deepEqual(event.snapshot,snapshot);checks++;assert.deepEqual(event.review,review);checks++;assert.deepEqual(event.result,first);checks++;
 await denied(`${identity()}${call(product,snapshot,key,{...review,notes:'Changed review'})}`,/fulfillment_request_conflict/);
 await denied(`${identity()}${call(product,snapshot,id(++n))}`,/initial_draft_required/);
 await denied(`update app_private.fulfillment_product_publication_events set review='{}' where id='${first.publication_event_id}';`,/immutable/);
 await denied(`delete from app_private.fulfillment_product_publication_events where id='${first.publication_event_id}';`,/immutable/);eq(await state(),before);
 const stale=await draft('STALE'),old=await read(stale);
 await adapter.exec(`update public.product_variants set price_cents=price_cents+1 where product_id='${stale}';`);
 await denied(`${identity()}${call(stale,old,id(++n))}`,/fulfillment_publication_changed/);eq(await scalar(`select status from public.products where id='${stale}';`),'draft');
 await adapter.exec(`update public.product_variants set price_cents=0 where product_id='${stale}';`);
 await denied(`${identity()}select public.read_fulfillment_product_publication('${owner}','${stale}');`,/pack_review_required/);
 await adapter.exec(`update public.product_variants set price_cents=100 where product_id='${stale}';update app_private.organization_pricing_settings set mode='organization_tier' where tenant_id='${owner}';`);
 await denied(`${identity()}select public.read_fulfillment_product_publication('${owner}','${stale}');`,/pack_pricing_unsupported/);eq(await scalar(`select mode from app_private.organization_pricing_settings where tenant_id='${owner}';`),'organization_tier');
 await adapter.exec(`update app_private.organization_pricing_settings set mode='standard' where tenant_id='${owner}';`);
 // A last-write failure must roll back visibility and event together.
 const rollback=await draft('ROLLBACK'),rollbackSnapshot=await read(rollback),rollbackKey=id(++n);
 await adapter.exec(`create function public.synthetic_reject_publication_receipt() returns trigger language plpgsql as $$begin
  if new.action='product_catalog_ready' then raise exception 'synthetic_final_receipt_failure' using errcode='23514';end if;return new;end$$;
  create trigger synthetic_reject_publication_receipt before insert on public.fulfillment_access_request_receipts for each row execute function public.synthetic_reject_publication_receipt();`);
 await denied(`${identity()}${call(rollback,rollbackSnapshot,rollbackKey)}`,/synthetic_final_receipt_failure/);
 eq(await scalar(`select status||':'||public_visible from public.products where id='${rollback}';`),'draft:false');
 eq(await scalar(`select count(*) from public.product_variants where product_id='${rollback}' and status='hidden' and not public_visible;`),'4');
 eq(await scalar(`select count(*) from app_private.fulfillment_product_publication_events where product_id='${rollback}';`),'0');eq(await scalar(`select count(*) from public.fulfillment_access_request_receipts where request_id='${rollbackKey}';`),'0');
 await adapter.exec(`drop trigger synthetic_reject_publication_receipt on public.fulfillment_access_request_receipts;drop function public.synthetic_reject_publication_receipt();`);
 const race=await draft('RACE'),raceSnapshot=await read(race),raceKey=id(++n);
 const lock=`select pg_advisory_xact_lock(hashtextextended('${actor}:${raceKey}',0));`,notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.5);`;
 const a=adapter.spawnSql(`begin;${identity()}${lock}${notice}${call(race,raceSnapshot,raceKey)}commit;`);await a.waitLock();
 const b=adapter.spawnSql(`begin;${identity()}${call(race,raceSnapshot,raceKey)}commit;`),[ar,br]=await Promise.all([a.done,b.done]);eq(ar.status,0,ar.stderr);eq(br.status,0,br.stderr);eq(parse(ar.stdout).publication_event_id,parse(br.stdout).publication_event_id);
 eq(await scalar(`select count(*) from app_private.fulfillment_product_publication_events where product_id='${race}';`),'1');
 // Recheck permission after the global retry-lock wait, including replay/read.
 const revoked=await draft('REVOKED'),revokedSnapshot=await read(revoked),revokedKey=id(++n);
 const revoker=adapter.spawnSql(`begin;select pg_advisory_xact_lock(hashtextextended('${actor}:${revokedKey}',0));${notice}
  update public.fulfillment_client_members set status='disabled' where client_tenant_id='${owner}' and user_id='${actor}';commit;`);await revoker.waitLock();
 const waiting=adapter.spawnSql(`begin;${identity()}${call(revoked,revokedSnapshot,revokedKey)}commit;`),[rr,wr]=await Promise.all([revoker.done,waiting.done]);eq(rr.status,0,rr.stderr);eq(wr.status,1,wr.stdout);assert.match(wr.stderr,/42501/);checks++;
 eq(await scalar(`select status from public.products where id='${revoked}';`),'draft');
 await denied(`${identity()}${call(product,snapshot,key)}`,/42501/);await denied(`${identity()}select public.read_fulfillment_product_publication_event('${owner}','${first.publication_event_id}');`,/42501/);
 await adapter.exec(`update public.fulfillment_client_members set status='active' where client_tenant_id='${owner}' and user_id='${actor}';`);
 const busy=adapter.spawnSql(`begin;select id from public.products where id='${revoked}' for update;${notice}select pg_sleep(1);commit;`);await busy.waitLock();
 await denied(`${identity()}${call(revoked,revokedSnapshot,id(++n))}`,/fulfillment_publication_busy/);eq((await busy.done).status,0);
 // Production TypeScript read/action/follow-up contracts against actual RPCs.
 let revokeProof=false;const invalidations=[];
 const session=async()=>({user:{id:actor},client:{rpc:async(name,args)=>{
  if(name==='read_fulfillment_product_publication')return {data:await read(args.p_product)};
  if(name==='mark_fulfillment_product_catalog_ready')return {data:parse(await adapter.exec(`${identity()}${call(args.p_product,args.p_snapshot,args.p_request,args.p_review)}`))};
  eq(name,'read_fulfillment_product_publication_event');
  if(revokeProof)await adapter.exec(`update public.fulfillment_client_members set status='disabled' where client_tenant_id='${owner}' and user_id='${actor}';`);
  return {data:parse(await adapter.exec(`${identity()}select public.read_fulfillment_product_publication_event('${owner}','${args.p_event}');`))};
 }}});
 const reader=loadProduction('lib/fulfillment-inventory/product-publication.ts',{'@/lib/fulfillment-operations/data':{getFulfillmentSession:session}});
 const {markProductCatalogReadyAction}=loadProduction('app/(fulfillment)/fulfillment/products/publication/actions.ts',{'@/lib/fulfillment-operations/data':{getFulfillmentSession:session},'next/cache':{revalidatePath:p=>invalidations.push(p)}});
 const application=await draft('APPLICATION'),typed=await reader.readProductPublication(owner,application),appKey=id(++n),appForm=new FormData();
 for(const[k,v]of Object.entries({ownerTenantId:owner,productId:application,requestId:appKey,snapshot:JSON.stringify(typed),reference:review.reference,notes:review.notes,identityChecked:'yes',pricesChecked:'yes',complianceChecked:'yes',reviewed:'yes'}))appForm.set(k,v);
 const applied=await markProductCatalogReadyAction({},appForm);ok(applied.saved,applied.error);eq(applied.saved.actor_user_id,actor);eq(invalidations.length,4);
 eq((await markProductCatalogReadyAction({},appForm)).saved?.publication_event_id,applied.saved.publication_event_id);
 const uncertainProduct=await draft('UNCERTAINAPP'),uncertainSnapshot=await reader.readProductPublication(owner,uncertainProduct),uncertainKey=id(++n),uncertainForm=new FormData();
 for(const[k,v]of appForm)uncertainForm.set(k,v);uncertainForm.set('productId',uncertainProduct);uncertainForm.set('snapshot',JSON.stringify(uncertainSnapshot));uncertainForm.set('requestId',uncertainKey);
 const invalidationsBefore=invalidations.length;revokeProof=true;
 const uncertain=await markProductCatalogReadyAction({},uncertainForm);eq(uncertain.uncertain,true);eq(uncertain.saved,undefined);eq(invalidations.length,invalidationsBefore);
 eq(await scalar(`select status from public.products where id='${uncertainProduct}';`),'active');
 await adapter.exec(`update public.fulfillment_client_members set status='active' where client_tenant_id='${owner}' and user_id='${actor}';`);revokeProof=false;
 const recovered=await markProductCatalogReadyAction({},uncertainForm);ok(recovered.saved,recovered.error);eq(recovered.saved.replayed,true);
 eq(await scalar(`select count(*) from app_private.fulfillment_product_publication_events where product_id='${uncertainProduct}';`),'1');
 console.log(`Product catalog readiness: ${checks} authority, exact-review, immutable proof, no-stock, rollback and concurrency assertions passed.`);return checks;
}
