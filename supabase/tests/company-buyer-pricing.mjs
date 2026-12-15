// Disposable PostgreSQL, fictional identities only; never connects to hosted data.
import assert from 'node:assert/strict';
import {readFileSync}from'node:fs';
import {PGlite}from'@electric-sql/pglite';
import {pgcrypto}from'@electric-sql/pglite/contrib/pgcrypto';
import {btree_gist}from'@electric-sql/pglite/contrib/btree_gist';
import {prepareTopTierPosFixture}from'./helpers/top-tier-pos-fixture.mjs';
import {id}from'./helpers/pos-processor-fixture.mjs';
import {buildCompanyBuyerPricing}from'../../scripts/build-company-buyer-pricing.mjs';
import {loadProduction}from'../../tests/helpers/load-production.mjs';
const native=process.argv.length===3&&process.argv[2]==='--native';assert.ok(process.argv.length===2||native);
let db,cluster,clusterRoot,checkRoot,connection;const clients=[];let checks=0;
const check=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 if(native){
  const {default:EmbeddedPostgres}=await import('embedded-postgres');
  const {mkdtemp,lstat,rm}=await import('node:fs/promises');const {join,dirname,resolve,basename}=await import('node:path');
  const {tmpdir}=await import('node:os');const {randomBytes}=await import('node:crypto');const {createServer}=await import('node:net');
  clusterRoot=await mkdtemp(join(tmpdir(),'solseal-company-buyer-'));
  checkRoot=async()=>{assert.equal(dirname(resolve(clusterRoot)),resolve(tmpdir()));assert.ok(basename(clusterRoot).startsWith('solseal-company-buyer-'));assert.equal((await lstat(clusterRoot)).isSymbolicLink(),false);};await checkRoot();
  const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
  cluster=new EmbeddedPostgres({databaseDir:join(clusterRoot,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();connection=cluster.getPgClient('postgres','127.0.0.1');await connection.connect();clients.push(connection);await connection.query('create extension pgcrypto');
  db={exec:s=>connection.query(s),query:(...args)=>connection.query(...args),close:async()=>{}};
 }else db=new PGlite({extensions:{pgcrypto,btree_gist}});
 const f=await prepareTopTierPosFixture(db,{canonicalPackIdentity:true});await f.root();
 // Existing published fixture product, matching the already-published live
 // catalog; this test exercises ordering, not a new publication attestation.
 await db.query('update public.product_variants set public_visible=true where id=$1',[f.variant]);
 await db.query('update public.products set public_visible=true where id=$1',[f.product]);
 for(const file of ['proposed-shared-stock-assembly-hold.sql','proposed-mixed-kit-minimum-evaluator.sql','proposed-mixed-kit-account-context.sql','proposed-mixed-kit-policy-binding.sql','proposed-mixed-kit-order-gateway.sql','proposed-mixed-kit-order-api.sql','proposed-shared-stock-checkout.sql','proposed-shared-stock-assembly-manifest.sql','proposed-shared-stock-inspection-delegation.sql','proposed-shared-stock-assembly-completion.sql','proposed-shared-stock-order-handoff-plan.sql','proposed-shared-stock-order-finalization.sql','proposed-shared-stock-order-api.sql','proposed-shared-stock-staff-api.sql','proposed-shared-stock-request-discovery.sql','proposed-shared-stock-packing-trace.sql','proposed-shared-stock-payment-release.sql','proposed-shared-stock-live-payment.sql','proposed-client-purchasing.sql','proposed-supplier-backorders.sql'])await db.exec(readFileSync('supabase/'+file,'utf8'));
 await db.exec(readFileSync('supabase/proposed-company-price-editor.sql','utf8'));
 const predecessors=JSON.parse(readFileSync('tmp/internal-buyer-predecessor-functions.json','utf8'));
 const changed=['valid_buyer_account_setup_input','buyer_account_setup_context','create_reviewed_buyer_account_core','register_fulfillment_buyer_setup_intent','manage_bulk_buyer','registered_pack_tier_price','read_bulk_buyer_portal','submit_bulk_buyer_order'];
 for(const p of predecessors.filter(p=>changed.includes(p.proname)))await db.exec(p.definition+';');
 await db.exec(JSON.parse(readFileSync('tmp/internal-buyer-current-commerce-guard.json','utf8')).definition+';');
 const extra=JSON.parse(readFileSync('tmp/internal-buyer-additional-functions.json','utf8'));
 await db.exec(extra.find(x=>x.name==='approved_selling_variant_price').definition+';');
 // Match the separately installed production hundred-ampule constraints.
 const pharma=readFileSync('supabase/proposed-pharma-package-100.sql','utf8');
 for(const table of['fulfillment_variant_packs','fulfillment_selling_price_variants']){
  const sql=pharma.split('\n').filter(s=>s.startsWith('alter table app_private.'+table+' ')).join('\n');assert.ok(sql);await db.exec(sql);
 }
 await db.exec("update app_private.organization_pricing_settings set mode='organization_tier'where tenant_id='"+f.tenant+"'");
 const route=id(96001),buyer=f.outsider,client=f.otherTenant;
 await db.query("update auth.users set email='internal@example.test'where id=$1",[buyer]);
 await db.query("insert into public.profiles(id,email,display_name)values($1,'internal@example.test','Fictional internal buyer')",[buyer]);
 const provider=id(96002);
 await db.query("insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status)values($1,$2,'external','active')",[provider,f.tenant]);
 await db.query("insert into public.fulfillment_provider_services(provider_id,service_key,status)values($1,'fulfillment','enabled')",[provider]);
 await db.query("insert into public.fulfillment_provider_members(provider_id,user_id,role,created_by)values($1,$2,'provider_manager',$2)",[provider,f.owner]);
 await db.query("insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by)select $1,'client',id,'manager',$2 from public.fulfillment_client_members where client_tenant_id=$3 and user_id=$2",[f.location,f.owner,f.tenant]);
 await db.query("insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by)values($1,$2)",[client,f.owner]);
 await db.query("insert into public.fulfillment_client_members(client_tenant_id,user_id,role,created_by)values($1,$2,'client_owner',$3)",[client,buyer,f.owner]);
 await db.query("insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled)values($1,'fictional-buyer','Fictional supplier',true)",[f.tenant]);
 const before=await f.value("select jsonb_build_object('stock',(select jsonb_agg(to_jsonb(x)order by id)from public.fulfillment_stock_balances x),'orders',(select count(*)from public.orders),'payments',(select count(*)from public.payment_transactions),'members',(select jsonb_agg(to_jsonb(x)order by client_tenant_id,user_id)from public.fulfillment_client_members x),'books',(select jsonb_agg(to_jsonb(x)order by id)from app_private.fulfillment_selling_price_books x)) value");
 await db.exec(buildCompanyBuyerPricing());
 await db.query("insert into app_private.buyer_company_price_routes(id,owner_tenant_id,version,client_tenant_id,source_location_id,ordering_email,account_name,approved_by,approval_reference,cost_manifest,category_tax_rates,cost_source_snapshot)values($1,$2,1,$3,$4,'internal@example.test','Fictional affiliate',$5,'Fictional explicit approval',$6,$7,app_private.company_buyer_cost_source($2,false))",[route,f.tenant,client,f.location,f.owner,JSON.stringify([{product_id:f.product,purchase_basis:{purchase_units:6,purchase_cost_cents:1400}}]),JSON.stringify({'medical-supplies':700,peptides:0,pharmaceuticals:0,cosmetics:700,'vitamins-supplements':700})]);
 await db.query('insert into app_private.buyer_company_price_heads(owner_tenant_id,route_id)values($1,$2)',[f.tenant,route]);
 const variants={6:f.variant};
 for(const n of[1,10,12,100]){
  const v=id(96100+n);variants[n]=v;
  const sku='SYNTHETIC-'+(n===1?'S1':'K'+n);
  await db.query("insert into public.product_variants(id,tenant_id,product_id,name,sku,price_cents,status)values($1,$2,$3,$4,$5,1000,'active')",[v,f.tenant,f.product,'Fictional '+n,sku]);
  await db.query('insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by)values($1,$2,$3,$4,$5)',[v,f.product,n,sku,f.owner]);
  await db.query("insert into app_private.fulfillment_selling_price_variants(variant_id,seller_tenant_id,book_id,retail_index,wholesale_index,pack_count,offer_kind,approval_reference)values($1,$2,$3,0,0,$4,'standard','Fictional mapping')",[v,f.tenant,f.book,n]);
 }
 for(const v of Object.values(variants))await db.query('insert into app_private.buyer_pack_price_anchors(id,owner_tenant_id,variant_id,route_id,snapshot)values(gen_random_uuid(),$1,$2,$3,app_private.company_buyer_pack_identity($1,$2,false))',[f.tenant,v,route]);
 const priced=async(plan,n=6,actor=f.owner)=>{await f.actor(actor);await f.root();return f.value('select app_private.registered_pack_tier_price($1,$2,$3,false)value',[f.tenant,variants[n],plan]);};
 check((await priced('retail')).unit_price_cents,4200);
 check((await priced('tier_2')).unit_price_cents,2800);
 check((await priced('top_tier')).unit_price_cents,9900);
 check(await priced('tier_3'),null);
 for(const[n,amount]of[[1,233],[6,1400],[10,2333],[12,2800],[100,23333]]){const p=await priced('internal_cost',n);assert.ok(p,'internal cost must resolve size '+n);check(p.unit_price_cents,amount);}
 check((await priced('internal_cost',12,buyer)).unit_price_cents,2800);
 await f.root();await db.exec('begin');
 await db.query("insert into app_private.fulfillment_company_cost_profiles(seller_tenant_id,profile_key,retail_index,wholesale_index,cost_cents,rules,version,updated_by)values($1,'fictional-new-cost',0,0,999,'{}',1,$2)",[f.tenant,f.owner]);
 check(await priced('internal_cost',6,buyer),null);check((await priced('tier_2')).unit_price_cents,2800);
 await db.exec('rollback');
 await f.root();await db.query("update public.fulfillment_client_members set status='disabled'where client_tenant_id=$1 and user_id=$2",[client,buyer]);
 check(await priced('internal_cost',6,buyer),null);
 await f.root();await db.query("update public.fulfillment_client_members set status='active'where client_tenant_id=$1 and user_id=$2",[client,buyer]);
 const published=await priced(null);check(Object.hasOwn(published,'internal_cost'),false);check(published.tier_2.unit_price_cents,2800);
 if(native){
  const holder=cluster.getPgClient('postgres','127.0.0.1');await holder.connect();clients.push(holder);
  const held=async sql=>{await holder.query('begin');try{await holder.query(sql,[f.tenant]);await f.actor(f.owner);await f.root();await assert.rejects(()=>f.value("select app_private.registered_pack_tier_price($1,$2,'tier_2',true)value",[f.tenant,f.variant]),e=>e.code==='40001');checks++;}finally{await holder.query('rollback');}};
  await held('select 1 from app_private.buyer_company_price_heads where owner_tenant_id=$1 for update');
  await held('select 1 from app_private.fulfillment_selling_price_sellers where seller_tenant_id=$1 for update');
  await held('select 1 from app_private.fulfillment_selling_price_variants where seller_tenant_id=$1 for update');
  await holder.query('begin');try{await holder.query("select pg_advisory_xact_lock(hashtextextended('named-price-sheet:'||$1::text||':top-tier',0))",[f.tenant]);await f.actor(f.owner);await f.root();await assert.rejects(()=>f.value("select app_private.registered_pack_tier_price($1,$2,'top_tier',true)value",[f.tenant,f.variant]),e=>e.code==='40001');checks++;}finally{await holder.query('rollback');}
  await holder.query('begin');try{await holder.query('select 1 from public.fulfillment_client_members where client_tenant_id=$1 and user_id=$2 for update',[client,buyer]);await f.actor(buyer);await f.root();await assert.rejects(()=>f.value("select app_private.registered_pack_tier_price($1,$2,'internal_cost',true)value",[f.tenant,f.variant]),e=>e.code==='40001');checks++;}finally{await holder.query('rollback');}
 }
 await f.actor(f.owner);const ctx=await f.value('select public.read_fulfillment_buyer_account_setup_context($1,$2)value',[f.tenant,f.location]);
 check(ctx.pricing.account_plans,['retail','tier_2','top_tier','internal_cost']);check(ctx.internal_purchase.ordering_email,'internal@example.test');
 const input={name:'Fictional affiliate',email:'internal@example.test',line1:'1 Example Street',line2:'',city:'Reno',region:'NV',postal_code:'89501',shipping_cents:0,tax_basis_points:0,pricing_tier:'internal_cost',fulfillment_location_id:f.location};
 const review={reference:'Fictional exact buyer review',address_checked:true,terms_checked:true,source_checked:true};
 const prepare=(key,value=input)=>f.value('select public.register_fulfillment_buyer_setup_intent($1,$2,$3,$4,$5)value',[f.tenant,JSON.stringify(value),JSON.stringify(ctx),JSON.stringify(review),key]);
 const confirm=key=>f.value('select public.confirm_fulfillment_buyer_account_setup($1,$2,$3,$4,$5)value',[f.tenant,JSON.stringify(input),JSON.stringify(ctx),JSON.stringify(review),key]);
 await assert.rejects(()=>prepare(id(97000),{...input,email:'other@example.test'}),e=>e.code==='23514');checks++;
 await assert.rejects(()=>prepare(id(97001),{...input,pricing_tier:'tier_3'}),e=>e.code==='23514');checks++;
 const key=id(97002);await prepare(key);const saved=await confirm(key);check(saved.after_image.pricing_tier,'internal_cost');check((await confirm(key)).replayed,true);
 await f.root();check(await f.value('select client_tenant_id value from app_private.buyer_internal_account_bindings where account_id=$1',[saved.account_id]),client);
 check(Number(await f.value('select count(*)value from public.bulk_buyer_members where account_id=$1',[saved.account_id])),0);
 // No automatic login grant: reviewed account creation alone is not access.
 await f.actor(buyer);await assert.rejects(()=>f.value('select app_private.require_buyer_account_access($1)value',[saved.account_id]),e=>e.code==='42501');checks++;
 await f.root();const after=await f.value("select jsonb_build_object('stock',(select jsonb_agg(to_jsonb(x)order by id)from public.fulfillment_stock_balances x),'orders',(select count(*)from public.orders),'payments',(select count(*)from public.payment_transactions),'members',(select jsonb_agg(to_jsonb(x)order by client_tenant_id,user_id)from public.fulfillment_client_members x),'books',(select jsonb_agg(to_jsonb(x)order by id)from app_private.fulfillment_selling_price_books x)) value");check(after,before);
 const tax=await f.value('select app_private.company_buyer_item_tax($1,$2,1400,0,true)value',[f.tenant,f.product]);check(tax.tax_cents,98);check(tax.basis_points,700);
 for(const role of['anon','authenticated','service_role'])for(const t of['buyer_company_price_routes','buyer_company_price_heads','buyer_internal_account_bindings','buyer_pack_price_anchors'])check(await f.value('select has_table_privilege($1,$2,\'SELECT\')value',[role,'app_private.'+t]),false);
 // Complete the real public reviewed access, receipt, release, catalog and
 // unpaid order pipeline inside this disposable database only.
 await f.actor(buyer);await f.value("select public.request_bulk_buyer_access('fictional-buyer','Fictional internal buyer')value");
 await f.root();const access=await f.value('select id value from public.bulk_buyer_access_requests where tenant_id=$1 and user_id=$2',[f.tenant,buyer]);
 await f.actor(f.owner);const accessSnapshot=await f.value('select public.read_fulfillment_customer_access_review($1,$2,$3)value',[f.tenant,access,saved.account_id]);
 await f.value('select public.confirm_fulfillment_customer_access($1,$2,$3,$4,$5,$6)value',[f.tenant,access,saved.account_id,JSON.stringify(accessSnapshot),JSON.stringify({reference:'Fictional authorized buyer',identity_checked:true,account_checked:true,scope_checked:true}),id(97003)]);
 // The production page requires an installed canonical policy reader even for
 // an account with no mixed-kit policy. Missing RPC must never mean standard.
 await f.root();const discoveryBefore=await f.value("select jsonb_build_object('stock',(select jsonb_agg(to_jsonb(x)order by id)from public.fulfillment_stock_balances x),'accounts',(select jsonb_agg(to_jsonb(x)order by id)from public.bulk_buyer_accounts x),'members',(select jsonb_agg(to_jsonb(x)order by account_id,user_id)from public.bulk_buyer_members x),'policies',(select count(*)from app_private.mixed_kit_policy_events),'orders',(select count(*)from public.orders),'payments',(select count(*)from public.payment_transactions))value");
 await db.exec(readFileSync('supabase/proposed-reviewed-checkout-discovery.sql','utf8'));
 for(const role of['anon','service_role'])check(await f.value("select has_function_privilege($1,'public.read_mixed_kit_cart(uuid,uuid)','EXECUTE')value",[role]),false);
 check(await f.value("select has_schema_privilege('authenticated','app_mixed_kit_api','CREATE')value"),false);
 check(await f.value("select has_table_privilege('authenticated','app_private.mixed_kit_policy_events','SELECT')value"),false);
 await f.actor(buyer);const discovery=await f.value('select public.read_mixed_kit_cart($1,null)value',[saved.account_id]);
 const discoveryParsed=loadProduction('lib/customer-portal/mixed-kit-cart-contracts.ts').MixedKitCartDiscoverySchema.safeParse(discovery);check(discoveryParsed.success,true);check(discovery.status,'not_scoped');check(discovery.actor_user_id,buyer);check(discovery.account_id,saved.account_id);
 await f.actor(f.owner);await assert.rejects(()=>f.value('select public.read_mixed_kit_cart($1,null)value',[saved.account_id]),e=>e.code==='42501');checks++;
 await f.actor(buyer);await assert.rejects(()=>f.value('select public.read_mixed_kit_cart($1,null)value',[id(97999)]),e=>e.code==='42501');checks++;
 await f.root();check(await f.value("select jsonb_build_object('stock',(select jsonb_agg(to_jsonb(x)order by id)from public.fulfillment_stock_balances x),'accounts',(select jsonb_agg(to_jsonb(x)order by id)from public.bulk_buyer_accounts x),'members',(select jsonb_agg(to_jsonb(x)order by account_id,user_id)from public.bulk_buyer_members x),'policies',(select count(*)from app_private.mixed_kit_policy_events),'orders',(select count(*)from public.orders),'payments',(select count(*)from public.payment_transactions))value"),discoveryBefore);
 await f.actor(f.owner);
 const receipt=await f.value('select public.receive_fulfillment_product_packages($1,null,$2,$3,$4)value',[f.tenant,f.location,JSON.stringify({variant_id:f.variant,receiving_reference:'Fictional cost receipt',supplier_lot_number:'SYN-COST',package_count:4,manufactured_at:'2025-01-01',expires_at:'2099-12-31'}),id(97004)]);
 await f.root();const stamp=await f.value('select updated_at::text value from public.batches where id=$1',[receipt.batch_id]);
 await f.actor(f.owner);await f.value('select public.review_fulfillment_package_quality($1,null,$2,$3,$4,$5,$6)value',[f.tenant,f.location,receipt.receipt_id,stamp,JSON.stringify({decision:'release',package_count:4,inspection_reference:'Fictional inspected lot',review_notes:'Fictional package checks',identity_checked:true,condition_checked:true,expiry_checked:true}),id(97005)]);
 const catalogSnapshot=await f.value('select public.read_fulfillment_buyer_catalog_review($1,$2,$3,$4)value',[f.tenant,saved.account_id,f.variant,receipt.batch_id]);
 const catalogContract=loadProduction('lib/customer-portal/catalog-review-contracts.ts').BuyerCatalogReviewSchema.safeParse(catalogSnapshot);assert.ok(catalogContract.success,JSON.stringify(catalogContract.error?.issues));checks++;
 check(catalogSnapshot.pricing.approved_pack_terms.unit_price_cents,1400);
 await f.value('select public.confirm_fulfillment_buyer_catalog($1,$2,$3,$4,$5,$6,$7,$8)value',[f.tenant,saved.account_id,f.variant,receipt.batch_id,JSON.stringify(catalogSnapshot),JSON.stringify({unit_price_cents:1400,minimum_quantity:1,quantity_increment:1,maximum_quantity:100000,price_tiers:[]}),JSON.stringify({reference:'Fictional reviewed offer',notes:'Fictional exact price and released stock',account_source_checked:true,pack_lot_checked:true,prices_checked:true}),id(97006)]);
 await f.actor(buyer);const portal=await f.value("select public.read_bulk_buyer_portal('fictional-buyer',$1)value",[saved.account_id]);
 check(portal.status,'ready');check(portal.catalog.length,1);check(portal.catalog[0].tax_basis_points,700);check(portal.catalog[0].quantity_available,4);
 assert.ok(loadProduction('lib/customer-portal/contracts.ts').CustomerPortalSchema.safeParse(portal).success);checks++;
 check(loadProduction('lib/customer-portal/checkout-mode-contracts.ts').checkedCustomerCheckoutMode(await f.value('select public.read_mixed_kit_cart($1,null)value',[saved.account_id]),portal,buyer),'standard');
 const orderKey=id(97007),lines=JSON.stringify([{variant_id:f.variant,batch_id:receipt.batch_id,quantity:1}]);
 const order=await f.value('select public.submit_bulk_buyer_order($1,$2,$3,$4,null)value',[orderKey,saved.account_id,lines,1498]);
 check(order.status,'submitted');check((await f.value('select public.submit_bulk_buyer_order($1,$2,$3,$4,null)value',[orderKey,saved.account_id,lines,1498])).order_id,order.order_id);
 const confirmation=(await f.value('select public.read_customer_order_confirmation($1,$2)value',[saved.account_id,orderKey])).confirmation;
 check(confirmation.payload.lines[0].company_price_evidence.selection.purchase_basis,{purchase_units:6,purchase_cost_cents:1400});check(confirmation.snapshot.tax_cents,98);
 const contract=loadProduction('lib/customer-portal/order-confirmation-contracts.ts').CustomerOrderConfirmationSchema.safeParse(confirmation);assert.ok(contract.success,JSON.stringify(contract.error?.issues));checks++;
 await f.root();check(Number(await f.value('select count(*)value from public.payment_transactions')),Number(before.payments));
 check(Number(await f.value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[receipt.batch_id])),3);
 await assert.rejects(()=>db.query("update app_private.buyer_company_price_routes set account_name='Changed'where id=$1",[route]),e=>e.code==='42501');checks++;
 console.log(JSON.stringify({status:'passed',checks,native,hosted:false,synthetic_order_verified:true,production_mutations:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{
 await db?.close();if(cluster){for(const c of clients)await c.end().catch(()=>{});await cluster.stop().catch(()=>{});await checkRoot();const{rm}=await import('node:fs/promises');await rm(clusterRoot,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
}
