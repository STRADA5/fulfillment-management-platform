import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
export async function runMixedKitCartDiscoveryContracts(adapter,here,f,{onFixture}={}){
 const {owner,account,otherAccount,buyer,seller,outsider,provider,store,warehouse,providerLines,state,refreshPolicy,syntheticReceive,syntheticPack}=f;
 const claims=(actor=buyer)=>`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const identity=(actor=buyer)=>`set role authenticated;${claims(actor)}`,parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{')));
 const scalar=async sql=>(await adapter.exec(sql)).trim();let checks=0;
 const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1);assert.match(r.stderr,pattern);checks++;};
 const {MixedKitCartDiscoverySchema:schema}=loadProduction('lib/customer-portal/mixed-kit-cart-contracts.ts');
 const valid=v=>{const parsed=schema.safeParse(v);ok(parsed.success,JSON.stringify(parsed.error));return v;};
 const sql=(which=account,after=null)=>`select public.read_mixed_kit_cart('${which}',${after?`'${after}'`:'null'});`;
 const read=async(which=account,after=null)=>valid(parse(await adapter.exec(identity()+sql(which,after))));
 const abi=await scalar(`select md5(pg_get_functiondef('public.read_bulk_buyer_portal(text,uuid)'::regprocedure)||pg_get_functiondef('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)'::regprocedure)||pg_get_functiondef('public.register_customer_order_intent(uuid,uuid,jsonb)'::regprocedure));`);
 const before=await state();await adapter.exec(readFileSync(join(here,'../proposed-mixed-kit-cart-discovery.sql'),'utf8'));eq(await state(),before);
 eq(await scalar(`select md5(pg_get_functiondef('public.read_bulk_buyer_portal(text,uuid)'::regprocedure)||pg_get_functiondef('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)'::regprocedure)||pg_get_functiondef('public.register_customer_order_intent(uuid,uuid,jsonb)'::regprocedure));`),abi);
 const providerPage=await read();eq(providerPage.status,'mixed_cart_context');eq(providerPage.catalog.length,1);eq(providerPage.catalog[0].units_per_pack,10);eq(providerPage.catalog[0].quantity_available,26);eq(providerPage.record.binding.context.source_location_id,warehouse);
 // Actual production routing DAL over the real authenticated local discovery
 // API. No new SQL, successful-write fixture or client policy authority.
 let modeActor=buyer,modeReadUnavailable=false;const modeCalls=[];
 const {readCustomerCheckoutMode}=loadProduction('lib/customer-portal/checkout-mode.ts',{'./data':{getCustomerPortalSession:async()=>({user:{id:modeActor},client:{rpc:async(name,args)=>{
  modeCalls.push(name);eq(name,'read_mixed_kit_cart');if(modeReadUnavailable)throw Error('SYNTHETIC_UNINSTALLED_OR_LOST_MODE_READ');
  try{return {data:parse(await adapter.exec(identity(modeActor)+sql(args.p_account,args.p_after))),error:null};}catch{return {data:null,error:{code:'42501'}};}
 }}})}});
 const {checkedCustomerCheckoutMode}=loadProduction('lib/customer-portal/checkout-mode-contracts.ts');
 const portalFor=async which=>parse(await adapter.exec(identity()+`select public.read_bulk_buyer_portal(null,'${which}');`));
 const currentPortal=await portalFor(account),otherPortal=await portalFor(otherAccount);
 eq(currentPortal.status,'ready');eq(otherPortal.status,'ready');
 eq(await readCustomerCheckoutMode(currentPortal,buyer),'mixed');eq(await readCustomerCheckoutMode(otherPortal,buyer),'standard');
 eq(await readCustomerCheckoutMode(currentPortal,outsider),'unavailable');
 modeActor=outsider;eq(await readCustomerCheckoutMode(currentPortal,buyer),'unavailable');modeActor=buyer;
 modeReadUnavailable=true;eq(await readCustomerCheckoutMode(currentPortal,buyer),'unavailable');modeReadUnavailable=false;
 eq(await state(),before);ok(modeCalls.every(n=>n==='read_mixed_kit_cart'));
 await read();eq(await state(),before);eq((await read(otherAccount)).status,'not_scoped');eq(await state(),before);
 for(const role of ['anon','service_role']){await deny(`set role ${role};${claims()}${sql()}`,/42501/);eq(await state(),before);}
 for(const actor of [outsider,seller,'cb100000-0000-4000-8000-000000000004']){await deny(identity(actor)+sql(),/42501/);eq(await state(),before);}
 await deny(`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{}';${sql()}`,/42501/);eq(await state(),before);
 // Same simple account/source generations are insufficient after provider drift.
 await adapter.withRolledBackSql(claims(seller)+`update public.fulfillment_provider_accounts set status=status where id='${provider}'`,async tx=>{
  const raw=await tx(identity()+sql()),r=Array.isArray(raw)?raw.at(-1):raw;const v=valid(r.rows[0].read_mixed_kit_cart);eq(v.status,'policy_unavailable');eq(v.reason,'review_required');eq(checkedCustomerCheckoutMode(v,currentPortal,buyer),'unavailable');
 });eq(await state(),before);
 const policy=providerPage.record.policy.policy_id;
 await adapter.withRolledBackSql(claims(seller)+`select app_private.revoke_mixed_kit_policy('${owner}','${account}','${policy}','SYNTHETIC-DISCOVERY-REVOKE',gen_random_uuid());`,async tx=>{
  const raw=await tx(identity()+sql()),r=Array.isArray(raw)?raw.at(-1):raw;const v=valid(r.rows[0].read_mixed_kit_cart);eq(v.status,'policy_unavailable');eq(v.reason,'revoked');eq(checkedCustomerCheckoutMode(v,currentPortal,buyer),'unavailable');
 });eq(await state(),before);
 for(const change of [`update public.batches set status='held' where id='${providerLines[0].batch_id}'`]){
  await adapter.withRolledBackSql(claims(seller)+change,async tx=>{const raw=await tx(identity()+sql()),r=Array.isArray(raw)?raw.at(-1):raw;const v=valid(r.rows[0].read_mixed_kit_cart);eq(v.status,'mixed_cart_context');eq(v.catalog.length,0);});eq(await state(),before);
 }
 // Received lot identity/expiry is immutable. Do not bypass that contract to
 // manufacture an expired eligible lot; prove the refusal leaves state intact.
 await deny(claims(seller)+`update public.batches set expires_at='2026-01-01' where id='${providerLines[0].batch_id}';`,/42501.*fulfillment_received_batch_immutable/);eq(await state(),before);
 for(const hold of [`select id from public.bulk_buyer_accounts where id='${account}' for update`,
  `select id from app_private.mixed_kit_policy_events where account_id='${account}' order by policy_version desc limit 1 for update`,
  `select id from public.fulfillment_provider_accounts where id='${provider}' for update`,
  `select id from public.bulk_buyer_catalog where account_id='${account}' and batch_id='${providerLines[0].batch_id}' for update`,
  `select id from public.batches where id='${providerLines[0].batch_id}' for update`,
  `select id from public.fulfillment_stock_balances where batch_id='${providerLines[0].batch_id}' for update`]){
  await adapter.withHeldSql(hold,async()=>{await deny(identity()+sql(),/40001/);eq(await readCustomerCheckoutMode(currentPortal,buyer),'unavailable');});eq(await state(),before);
 }
 // Explicitly synthetic own-source transition and independently reviewed policy.
 // Canonical receiving/quality/catalog writers create distinct lot choices.
 await adapter.exec(`update public.bulk_buyer_accounts set fulfillment_location_id='${store}' where id='${account}';`);await refreshPolicy();
 const own=await read();eq(own.status,'mixed_cart_context');eq(own.catalog.length,4);deep(own.catalog.map(i=>i.units_per_pack).sort((a,b)=>a-b),[6,6,10,12]);
 for(let n=0;n<10;n++)await syntheticReceive(syntheticPack);
 await refreshPolicy();const seeded=await state(),first=await read();eq(first.catalog.length,10);ok(first.next_cursor);eq(first.next_cursor,first.catalog[9].id);
 const second=await read(account,first.next_cursor);eq(second.catalog.length,4);eq(second.next_cursor,null);
 const all=[...first.catalog,...second.catalog];eq(new Set(all.map(i=>i.id)).size,14);eq(all.filter(i=>i.variant_id===syntheticPack.variant_id).length,11);
 // Transaction-local native counters prove that each lot still takes the
 // canonical locks while full availability projection happens only twice.
 // No function replacement, fabricated response or global stats reset.
 await adapter.withRolledBackSql("set local track_functions='all';",async tx=>{
  const raw=await tx(identity()+sql()),r=Array.isArray(raw)?raw.at(-1):raw;deep(valid(r.rows[0].read_mixed_kit_cart),first);
  const measured=await tx(`reset role;select jsonb_build_object(
   'portal',coalesce((select calls from pg_stat_xact_user_functions where funcid='public.read_bulk_buyer_portal(text,uuid)'::regprocedure),0),
   'locks',coalesce((select calls from pg_stat_xact_user_functions where funcid='app_private.lock_buyer_mixed_kit_account_context(uuid,jsonb)'::regprocedure),0),
   'full_context',coalesce((select calls from pg_stat_xact_user_functions where funcid='app_private.read_buyer_mixed_kit_account_context(uuid,jsonb)'::regprocedure),0));`);
  const stats=(Array.isArray(measured)?measured.at(-1):measured).rows[0].jsonb_build_object;
  eq(Number(stats.portal),2);eq(Number(stats.locks),first.catalog.length);eq(Number(stats.full_context),0);
 });eq(await state(),seeded);
 // Every selected lot, including later repeated-variant lots, must still
 // refuse a competing batch or available/reserved-balance lock.
 for(const item of first.catalog)for(const table of ['batches','fulfillment_stock_balances']){
  await adapter.withHeldSql(`select id from public.${table} where ${table==='batches'?'id':'batch_id'}='${item.batch_id}' for update`,async()=>await deny(identity()+sql(),/40001/));
  eq(await state(),seeded);
 }
 const lockFlags=parse(await adapter.exec(`select jsonb_build_object('definer',prosecdef,'config',proconfig) from pg_proc where oid='app_private.lock_buyer_mixed_kit_account_context(uuid,jsonb)'::regprocedure;`));
 eq(lockFlags.definer,false);deep(lockFlags.config,['search_path=""']);
 for(const role of ['anon','authenticated','service_role'])eq(await scalar(`select has_function_privilege('${role}','app_private.lock_buyer_mixed_kit_account_context(uuid,jsonb)','EXECUTE');`),'false');
 const final=await read(account,all.at(-1).id);eq(final.catalog.length,0);eq(final.next_cursor,null);eq(await state(),seeded);
 for(const item of all){eq(item.minimum_quantity,1);eq(item.quantity_increment,1);eq(item.maximum_quantity,25);eq(item.units_per_pack!==1,true);}
 for(const [schema,name,definer]of [['app_private','read_mixed_kit_cart_discovery',false],['app_mixed_kit_api','discover_cart',true],['public','read_mixed_kit_cart',false]]){
  const flags=parse(await adapter.exec(`select jsonb_build_object('definer',prosecdef,'config',proconfig) from pg_proc where oid='${schema}.${name}(uuid,uuid)'::regprocedure;`));eq(flags.definer,definer);deep(flags.config,['search_path=""']);
  for(const role of ['anon','authenticated','service_role'])eq(await scalar(`select has_function_privilege('${role}','${schema}.${name}(uuid,uuid)','EXECUTE');`),String(role==='authenticated'&&schema!=='app_private'));
 }
 eq(await scalar(`select has_schema_privilege('authenticated','app_private','USAGE');`),'false');eq(await scalar('select count(*) from public.payment_transactions;'),'0');
 console.log(`Mixed-kit cart discovery: ${checks} scope/revocation/drift/package/terms/lot/pagination/hold/ACL/no-write assertions passed. No cart activation.`);
 await onFixture?.(f);
 return checks;
}
