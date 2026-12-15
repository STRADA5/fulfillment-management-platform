import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
export async function runBuyerCatalogRecoveryContracts(adapter){
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',other='cb100000-0000-4000-8000-000000000003';
 const identity=(user=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim(),quote=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`;
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;},deep=(...v)=>{assert.deepEqual(...v);checks++;};
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 const listSql=(cursor,scope=owner)=>`select public.list_fulfillment_buyer_catalog_requests('${scope}',${cursor?`'${cursor.recorded_at}'`:'null'},${cursor?`'${cursor.event_id}'`:'null'});`;
 const requestSql=(request,scope=owner)=>`select public.read_fulfillment_buyer_catalog_request('${scope}','${request}');`;
 const list=async cursor=>parse(await adapter.exec(identity()+listSql(cursor))),read=async request=>parse(await adapter.exec(identity()+requestSql(request)));
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(c) order by id) from public.bulk_buyer_catalog c),
  (select jsonb_agg(to_jsonb(e) order by id) from app_private.fulfillment_buyer_catalog_events e),
  (select jsonb_agg(to_jsonb(r) order by actor_user_id,request_id) from public.fulfillment_access_request_receipts r),
  (select jsonb_agg(to_jsonb(a) order by id) from public.bulk_buyer_audit a),
  (select jsonb_agg(to_jsonb(b) order by id) from public.batches b),(select jsonb_agg(to_jsonb(s) order by id) from public.fulfillment_stock_balances s),
  (select count(*) from public.fulfillment_stock_ledger),(select count(*) from public.orders),(select count(*) from public.order_inventory_reservations),(select count(*) from public.payment_transactions));`);
 for(const sig of ['list_fulfillment_buyer_catalog_requests(uuid,timestamp with time zone,uuid)','read_fulfillment_buyer_catalog_request(uuid,uuid)'])
  for(const role of ['authenticated','anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','public.${sig}','EXECUTE');`),role==='authenticated'?'true':'false');
 for(const role of ['authenticated','anon','service_role']){
  eq(await scalar(`select has_function_privilege('${role}','app_private.buyer_catalog_request_bound(app_private.fulfillment_buyer_catalog_events)','EXECUTE');`),'false');
  eq(await scalar(`select has_table_privilege('${role}','app_private.fulfillment_buyer_catalog_events','SELECT');`),'false');
 }
 const baseline=await state(),first=await list();eq(first.read_only,true);eq(first.actor_user_id,actor);eq(first.owner_tenant_id,owner);eq(first.inventory_changed,false);eq(first.catalog_changed,false);ok(first.items.length>0);
 for(const operation of ['created','updated','withdrawn'])ok(first.items.some(i=>i.operation===operation));
 const contracts=loadProduction('lib/customer-portal/catalog-recovery-contracts.ts');ok(contracts.BuyerCatalogRecoveryIndexSchema.safeParse(first).success);
 for(const item of first.items){const proof=await read(item.request_id);eq(proof.event.id,item.event_id);eq(proof.event.actor_user_id,actor);ok(contracts.BuyerCatalogRecoveredRequestSchema.safeParse(proof).success);}
 eq((await read(randomUUID())).event,null);eq(await state(),baseline);
 for(const sql of [listSql(),requestSql(first.items[0].request_id)]){
  for(const user of [buyer,other])await deny(identity(user)+sql,/42501/);
  for(const role of ['anon','service_role'])await deny(`set role ${role};${sql}`,/42501/);
 }
 await deny(identity()+listSql(null,randomUUID()),/42501/);await deny(identity()+requestSql(first.items[0].request_id,randomUUID()),/42501/);
 for(const [time,key]of [[null,randomUUID()],['2026-10-18T13:30:00Z',null],['infinity',randomUUID()],['-infinity',randomUUID()],['0001-01-01 BC',randomUUID()],['10000-01-01',randomUUID()]])
  await deny(`${identity()}select public.list_fulfillment_buyer_catalog_requests('${owner}',${time?`'${time}'`:'null'},${key?`'${key}'`:'null'});`,/22023/);
 await deny(`${identity()}select public.read_fulfillment_buyer_catalog_request('${owner}',null);`,/22023/);eq(await state(),baseline);
 // Other currently authorized staff must not discover this actor's requests.
 // These explicit fictional grants exist ONLY in the runner's disposable clone.
 await adapter.exec(`insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values('${owner}','${other}','admin','active','tenant');
  insert into public.fulfillment_client_members(client_tenant_id,user_id,role,created_by) values('${owner}','${other}','client_owner','${actor}');`);
 const otherIndex=parse(await adapter.exec(identity(other)+listSql()));eq(otherIndex.items.length,0);eq(otherIndex.actor_user_id,other);
 eq(parse(await adapter.exec(identity(other)+requestSql(first.items[0].request_id))).event,null);
 const ten=first.items.find(i=>i.sku.endsWith('-K10')),account=ten.account_id;
 const terms={unit_price_cents:105,minimum_quantity:2,quantity_increment:2,maximum_quantity:6,price_tiers:[{minimum_quantity:3,unit_price_cents:100},{minimum_quantity:5,unit_price_cents:90}]};
 const review={reference:'SYNTHETIC-RECOVERY',notes:'Fictional closed-tab committed result discovery',account_source_checked:true,pack_lot_checked:true,prices_checked:true};
 const save=key=>`select public.confirm_fulfillment_buyer_catalog('${owner}','${account}','${ten.variant_id}','${ten.batch_id}',public.read_fulfillment_buyer_catalog_review('${owner}','${account}','${ten.variant_id}','${ten.batch_id}'),${quote(terms)},${quote(review)},'${key}');`;
 // No history lock or mutation retry: while an actual save is uncommitted the
 // read returns no visible event. A later committed result becomes discoverable.
 const uncertainKey=randomUUID();await adapter.withHeldSql(identity()+save(uncertainKey),async()=>{
  eq((await read(uncertainKey)).event,null);
  eq((await list()).items.some(i=>i.request_id===uncertainKey),false);
 });eq((await read(uncertainKey)).event,null);
 const actual=parse(await adapter.exec(identity()+save(uncertainKey)));eq((await read(uncertainKey)).event.id,actual.catalog_event_id);
 // Several actual reviewed saves, not forged receipts, exercise >50 history.
 await adapter.exec(`${identity()}do $$begin for n in 1..55 loop perform public.confirm_fulfillment_buyer_catalog('${owner}','${account}','${ten.variant_id}','${ten.batch_id}',
  public.read_fulfillment_buyer_catalog_review('${owner}','${account}','${ten.variant_id}','${ten.batch_id}'),${quote(terms)},${quote(review)},gen_random_uuid());end loop;end$$;`);
 const page=await list();eq(page.items.length,50);ok(page.next_cursor);deep(page.next_cursor,{event_id:page.items[49].event_id,recorded_at:page.items[49].recorded_at});
 const next=await list(page.next_cursor),all=[...page.items,...next.items];eq(next.next_cursor,null);ok(next.items.length>0);eq(new Set(all.map(i=>i.event_id)).size,all.length);
 ok(all.every((i,n)=>n===0||contracts.catalogRecoveryBefore(i,all[n-1])));ok(contracts.BuyerCatalogRecoveryIndexSchema.safeParse(page).success);ok(contracts.BuyerCatalogRecoveryIndexSchema.safeParse(next).success);
 eq((await list({event_id:all.at(-1).event_id,recorded_at:all.at(-1).recorded_at})).items.length,0);
 const edge=page.items[0];eq((await list({recorded_at:edge.recorded_at,event_id:edge.event_id})).items.some(i=>i.event_id===edge.event_id),false);
 // Exact original evidence remains discoverable after later versions, holds
 // and renamed identities. No current readiness filter or live-label join.
 await adapter.exec(`update public.bulk_buyer_accounts set active=false,name='SYNTHETIC renamed buyer' where id='${account}';update public.batches set status='held' where id='${ten.batch_id}';`);
 const heldBefore=await state(),historical=await read(uncertainKey);eq(historical.event.id,actual.catalog_event_id);eq(historical.event.snapshot.account.name,actual.snapshot.account.name);
 ok((await list()).items.some(i=>i.request_id===uncertainKey)===false); // It is outside the first50, not lost.
 eq((await list(page.next_cursor)).items.some(i=>i.request_id===uncertainKey),true);eq(await state(),heldBefore);
 let calls=0;const readers=loadProduction('lib/customer-portal/catalog-recovery.ts',{'./data':{getCustomerPortalSession:async()=>({user:{id:actor},client:{rpc:async(name,args)=>{
  calls++;return {data:parse(await adapter.exec(identity()+(name==='read_fulfillment_buyer_catalog_request'?requestSql(args.p_request):listSql(args.p_before_at?{recorded_at:args.p_before_at,event_id:args.p_before_id}:undefined))))};
 }}})}});
 eq((await readers.readBuyerCatalogRequest(owner,uncertainKey)).event.id,actual.catalog_event_id);eq((await readers.listBuyerCatalogRequests(owner)).items.length,50);eq((await readers.listBuyerCatalogRequests(owner,page.next_cursor)).items.length,next.items.length);eq(calls,3);eq(await state(),heldBefore);
 const {default:Page}=loadProduction('app/(fulfillment)/fulfillment/buyers/catalog/recovery/page.tsx',{
  '@/lib/customer-portal/catalog-recovery':readers,
  '@/lib/fulfillment-operations/data':{getFulfillmentSession:async()=>({user:{id:actor}}),listFulfillmentWorkspaces:async()=>[{id:owner,name:'Synthetic recovery business'}]},
  '@/lib/fulfillment-access/data':{listFulfillmentAccessContexts:async()=>({platform_admin:false,clients:[],providers:[]})},
  '@/components/fulfillment-operations/shell':{OperationsShell:({children})=>children},'next/link':{__esModule:true,default:({children,...props})=>React.createElement('a',props,children)}});
 const render=async request=>renderToStaticMarkup(await Page({searchParams:Promise.resolve({client:owner,...(request?{request}:{})})}));
 const positive=await render(uncertainKey);ok(positive.includes('Saved catalog result verified'));ok(positive.includes(actual.catalog_event_id));ok(positive.includes(uncertainKey));
 const recent=await render();eq((recent.match(/<article/g)??[]).length,50);eq(await state(),heldBefore);
 // Ordinary row and original request locks cannot make these reads replay or
 // wait for a mutation. Readers operate on committed MVCC history only.
 await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${uncertainKey}',0));select id from public.bulk_buyer_accounts where id='${account}' for update;select id from public.batches where id='${ten.batch_id}' for update`,async()=>{
  eq((await read(uncertainKey)).event.id,actual.catalog_event_id);eq((await list()).items.length,50);
 });eq(await state(),heldBefore);
 await adapter.exec(`update public.fulfillment_client_members set status='disabled' where client_tenant_id='${owner}' and user_id='${actor}';`);
 await deny(identity()+listSql(),/42501/);await deny(identity()+requestSql(uncertainKey),/42501/);eq(await state(),heldBefore);
 const revoked=await render(uncertainKey);ok(revoked.includes('recovery is unavailable'));eq(revoked.includes('Saved catalog result verified'),false);eq(await state(),heldBefore);
 await adapter.exec(`update public.fulfillment_client_members set status='active' where client_tenant_id='${owner}' and user_id='${actor}';update public.bulk_buyer_accounts set active=true,name='${actual.snapshot.account.name.replaceAll("'","''")}' where id='${account}';update public.batches set status='available' where id='${ten.batch_id}';`);
 // Leave the pre-existing withdrawal-index suite's fixture assumptions intact.
 await adapter.exec(`${identity()}select public.withdraw_fulfillment_buyer_catalog('${owner}','${account}','${ten.variant_id}','${ten.batch_id}',public.read_fulfillment_buyer_catalog_withdrawal_review('${owner}','${account}','${ten.variant_id}','${ten.batch_id}'),
  '{"reference":"SYNTHETIC-RECOVERY-END","notes":"Restore hidden offering after history checks","offering_checked":true,"effect_checked":true}',gen_random_uuid());`);
 await adapter.exec(`update public.fulfillment_client_members set status='disabled' where client_tenant_id='${owner}' and user_id='${other}';`);
 console.log(`Buyer catalog recovery: ${checks} real committed-history/paging/actor-isolation/in-flight/ACL/no-write/application assertions passed.`);return checks;
}
