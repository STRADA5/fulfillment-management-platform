import{readFileSync}from'node:fs';
import{prepareQuoteAcceptanceFixture}from'./quote-acceptance-fixture.mjs';
import{buildCompanyBuyerPricing}from'../../../scripts/build-company-buyer-pricing.mjs';
export async function prepareSharedPosFixture(db,{internalCost=false,unpricedStock=false,productName='Synthetic shared supply'}={}){
 const f=await prepareQuoteAcceptanceFixture(db),id=f.id;
 await db.query("insert into app_private.fulfillment_named_price_sheets(owner_tenant_id,plan_key,version,currency,rows,source_sha256,approval_reference)values($1,'top-tier',3,'USD',$2,repeat('a',64),'Fictional exact Top Tier identity')",[f.client,JSON.stringify([{source_code:'SYN',name:'Synthetic supply',specification:'10 mg',prices:f.topTierPrices}])]);
 for(const file of ['proposed-accepted-quote-invoices-core.sql','proposed-shared-stock-assembly-hold.sql','proposed-shared-stock-assembly-manifest.sql','proposed-shared-stock-inspection-delegation.sql','proposed-shared-stock-assembly-completion.sql','proposed-client-purchasing.sql'])await db.exec(readFileSync('supabase/'+file,'utf8'));
 // Install the current production body; the hosted predecessor hash is checked
 // separately against production, not against PGlite's function pretty-printer.
 const buyerGuard=readFileSync('supabase/proposed-buyer-owned-source-guard.sql','utf8');
 await db.exec(buyerGuard.slice(buyerGuard.indexOf('create or replace function'),buyerGuard.lastIndexOf('commit;')));
 await db.exec("create function app_private.valid_inventory_category(text)returns boolean language sql immutable as $$select $1 in('peptides','cartridges','medical-supplies','cosmetics','vitamins-supplements','pharmaceuticals','tests')$$");
 await db.exec(readFileSync('supabase/proposed-workspace-shared-stock.sql','utf8'));
 await db.exec(readFileSync('supabase/proposed-shared-stock-blend-names.sql','utf8').replace(/do \$guard\$begin[\s\S]*?end \$guard\$;/,''));
 for(const file of ['proposed-mixed-kit-policy-binding.sql','proposed-mixed-kit-order-gateway.sql','proposed-shared-stock-checkout.sql','proposed-shared-stock-order-handoff-plan.sql','proposed-shared-stock-order-finalization.sql'])await db.exec(readFileSync('supabase/'+file,'utf8'));
 await db.exec(readFileSync('supabase/proposed-shared-pos-source-offers.sql','utf8'));
 await db.exec(readFileSync('supabase/proposed-shared-pos-sales.sql','utf8'));
 await db.exec(readFileSync('supabase/proposed-shared-pos-stock-work.sql','utf8'));
 await db.exec(readFileSync('supabase/proposed-shared-pos-stock-allocation.sql','utf8'));
 await db.exec(readFileSync('supabase/proposed-reviewed-stock-adjustment.sql','utf8'));
 const outputGuard=readFileSync('supabase/proposed-shared-pos-output-guard.sql','utf8');
 await db.exec(outputGuard.slice(outputGuard.indexOf('CREATE OR REPLACE FUNCTION'),outputGuard.lastIndexOf('commit;')));
 // Production already supports warehouse boxes of 100. Match those installed
 // constraints and the unchanged installed stage routine in disposable tests.
 const pharma=readFileSync('supabase/proposed-pharma-package-100.sql','utf8');
 await db.exec(pharma.split('\n').filter(line=>line.startsWith('alter table ')).join('\n'));
 const installedPackageFunctions=JSON.parse(readFileSync('tmp/pharma-package-100-patched-functions.json','utf8'));
 await db.exec(installedPackageFunctions.find(x=>x.proname==='stage_shared_stock_assembly_hold').patched+';');
 await db.query('insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by)values($1,$2)',[f.supplier,f.manager]);
 await db.query("insert into public.fulfillment_client_members(client_tenant_id,user_id,role,created_by)values($1,$2,'client_owner',$2)",[f.supplier,f.manager]);
 // The isolated extraction's older supplier guard uses a tenant owner. The
 // production guard separately recognizes its existing provider manager.
 await db.query('insert into public.profiles(id,email)select id,email from auth.users where id=$1',[f.manager]);
 await db.query("insert into public.tenant_members(tenant_id,user_id,role,status,access_origin)values($1,$2,'owner','active','tenant')",[f.supplier,f.manager]);
 await db.query("insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference)values($1,'organization_tier',$2,'Fictional source prices')",[f.supplier,f.manager]);
 await db.query("insert into public.fulfillment_client_services(relationship_id,service_key,status)select id,'fulfillment','enabled'from public.fulfillment_client_relationships where client_tenant_id=$1",[f.client]);
 await db.query("insert into app_private.fulfillment_quote_invoice_settings(tenant_id,enabled,approval_reference,category_tax_rates)values($1,true,'Fictional invoice policy','{\"peptides\":0}')",[f.client]);
 const product=id(22000),category=id(22001),customer=id(22002),address=id(22003),account=id(22004),association=id(22005);
 await db.query("insert into public.product_categories(id,tenant_id,name,slug)values($1,$2,'Peptides','peptides')",[category,f.supplier]);
 await db.query("insert into public.products(id,tenant_id,name,slug,classification,status,category_id,public_visible)values($1,$2,$4,'fictional-shared-sale','research_only','active',$3,true)",[product,f.supplier,category,productName]);
 await db.query("insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by)values($1,$2,'SHARED-SALE',$3)",[product,f.supplier,f.manager]);
 for(const size of [1,6,10,12]){
  const variant=id(22100+size),sku='SYN-SALE-'+size;
  await db.query("insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents,status,public_visible)values($1,$2,$3,$4,$5,1000,'active',true)",[variant,f.supplier,product,sku,'Pack '+size]);
  await db.query("insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by)values($1,$2,$3,$4,$5)",[variant,product,size,sku,f.manager]);
  await db.query("insert into app_private.fulfillment_selling_price_variants(variant_id,seller_tenant_id,book_id,retail_index,wholesale_index,pack_count,approval_reference)values($1,$2,$3,0,0,$4,'Fictional exact identity')",[variant,f.supplier,f.book,size]);
 }
 const publication={publication_event_id:id(22006),product_id:product,owner_tenant_id:f.supplier,actor_user_id:f.manager,snapshot:{}};
 await db.query("insert into public.fulfillment_access_request_receipts(actor_user_id,request_id,action,payload,result)values($1,$2,'product_catalog_ready',$3,$4)",[f.manager,id(22007),JSON.stringify({owner_tenant_id:f.supplier,product_id:product,snapshot:{},review:{}}),JSON.stringify(publication)]);
 await db.query("insert into app_private.fulfillment_product_publication_events values($1,$2,$3,$4,$5,'{}','{}',$6,now())",[id(22006),f.supplier,product,f.manager,id(22007),JSON.stringify(publication)]);
 await f.actor(f.manager);
 for(const size of[1,6,10,12]){
  const variant=id(22100+size),snapshot=await f.value('select public.read_fulfillment_pack_tier_price_review($1,$2)value',[f.supplier,variant]);
  const amount={1:700,6:4200,10:7000,12:8400}[size];
  await f.value('select public.approve_fulfillment_pack_tier_price($1,$2,$3,$4,$5,$6)value',[f.supplier,variant,JSON.stringify(snapshot),JSON.stringify({tier_2:{unit_price_cents:amount,minimum_quantity:1,quantity_increment:1,maximum_quantity:100000},tier_3:null}),JSON.stringify({reference:'FICTIONAL-PRICES',notes:'Fictional registered source prices',identity_checked:true,prices_checked:true,package_rules_checked:true}),id(22150+size)]);
 }
 const location=(await f.value("select public.create_fulfillment_location('provider',$1,null,'warehouse','SALE-SOURCE','Fictional shared sale warehouse','America/Chicago',$2,$3)value",[f.provider,JSON.stringify({name:'Fictional warehouse',line1:'10 Example St',city:'Reno',region:'NV',postal_code:'89501',country_code:'US'}),id(22008)])).location_id;
 await db.exec('reset role');const providerMember=await f.value('select id value from public.fulfillment_provider_members where provider_id=$1 and user_id=$2',[f.provider,f.manager]);await f.actor(f.manager);
 await f.value("select public.set_fulfillment_location_assignment($1,'provider',$2,'manager','active',null,$3)value",[location,providerMember,id(22011)]);
 const receipt=await f.value('select public.receive_fulfillment_product_packages($1,$2,$3,$4,$5)value',[f.supplier,f.provider,location,JSON.stringify({variant_id:id(22110),receiving_reference:'FICTIONAL-SHARED-SALE',supplier_lot_number:'FICTIONAL-LOT',manufactured_at:'2026-01-01',expires_at:'2029-01-01',package_count:2}),id(22009)]);
 const quality=await f.value('select public.read_fulfillment_package_quality($1,$2,$3,$4)value',[f.supplier,f.provider,location,receipt.receipt_id]);
 await f.value('select public.review_fulfillment_package_quality($1,$2,$3,$4,$5,$6,$7)value',[f.supplier,f.provider,location,receipt.receipt_id,quality.batch_updated_at,JSON.stringify({decision:'release',inspection_reference:'FICTIONAL-QC',review_notes:'Synthetic goods only',package_count:2,identity_checked:true,condition_checked:true,expiry_checked:true}),id(22010)]);
 await db.exec('reset role');
 await db.query("insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled)values($1,'fictional-shared-sale','Fictional source',true)",[f.supplier]);
 await db.query("insert into public.customers(id,tenant_id,email,first_name)values($1,$2,'buyer@example.invalid','Fictional buyer')",[customer,f.supplier]);
 await db.query("insert into public.customer_addresses(id,tenant_id,customer_id,name,line1,city,region,postal_code)values($1,$2,$3,'Fictional buyer','2 Example St','Reno','NV','89501')",[address,f.supplier,customer]);
 await db.query("insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,pricing_tier,fulfillment_location_id)values($1,$2,$3,$4,'Fictional reseller',true,'tier_2',$5)",[account,f.supplier,customer,address,location]);
 await db.query('insert into public.bulk_buyer_members(account_id,user_id)values($1,$2)',[account,f.clientOwner]);
 await db.query("insert into app_private.client_supplier_accounts(id,supplier_tenant_id,client_tenant_id,buyer_account_id,status,proposed_by,accepted_by,accepted_at)values($1,$2,$3,$4,'active',$5,$6,now())",[association,f.supplier,f.client,account,f.manager,f.clientOwner]);
 await f.actor(f.manager);
 const initialOffer=await f.value('select public.read_fulfillment_buyer_catalog_review($1,$2,$3,$4)value',[f.supplier,account,id(22110),receipt.batch_id]);
 await f.value('select public.confirm_fulfillment_buyer_catalog($1,$2,$3,$4,$5,$6,$7,$8)value',[f.supplier,account,id(22110),receipt.batch_id,JSON.stringify(initialOffer),JSON.stringify({unit_price_cents:7000,minimum_quantity:1,quantity_increment:1,maximum_quantity:100000,price_tiers:[]}),JSON.stringify({reference:'Fictional original buyer offer',notes:'Original existing buyer product scope',account_source_checked:true,pack_lot_checked:true,prices_checked:true}),id(22289)]);
 if(internalCost){
  await db.exec('reset role');
  const predecessors=JSON.parse(readFileSync('tmp/internal-buyer-predecessor-functions.json','utf8'));
  const changed=['valid_buyer_account_setup_input','buyer_account_setup_context','create_reviewed_buyer_account_core','register_fulfillment_buyer_setup_intent','manage_bulk_buyer','registered_pack_tier_price','read_bulk_buyer_portal','submit_bulk_buyer_order'];
  for(const p of predecessors.filter(p=>changed.includes(p.proname)))await db.exec(p.definition+';');
  await db.exec(JSON.parse(readFileSync('tmp/internal-buyer-current-commerce-guard.json','utf8')).definition+';');
  const extra=JSON.parse(readFileSync('tmp/internal-buyer-additional-functions.json','utf8'));
  await db.exec(extra.find(x=>x.name==='approved_selling_variant_price').definition+';');
  await db.exec(buildCompanyBuyerPricing());
  const route=id(22270);
  await db.query("insert into app_private.buyer_company_price_routes(id,owner_tenant_id,version,client_tenant_id,source_location_id,ordering_email,account_name,approved_by,approval_reference,cost_manifest,category_tax_rates,cost_source_snapshot)values($1,$2,1,$3,$4,'buyer@example.invalid','Fictional reseller',$5,'Fictional internal purchase route',$6,'{\"peptides\":0}',app_private.company_buyer_cost_source($2,false))",[route,f.supplier,f.client,location,f.manager,JSON.stringify([{product_id:product,purchase_basis:{purchase_units:10,purchase_cost_cents:1000}}])]);
  await db.query('insert into app_private.buyer_company_price_heads(owner_tenant_id,route_id)values($1,$2)',[f.supplier,route]);
  await db.query('insert into app_private.buyer_internal_account_bindings(account_id,route_id,client_tenant_id)values($1,$2,$3)',[account,route,f.client]);
  for(const size of[1,6,10,12])await db.query('insert into app_private.buyer_pack_price_anchors(id,owner_tenant_id,variant_id,route_id,snapshot)values(gen_random_uuid(),$1,$2,$3,app_private.company_buyer_pack_identity($1,$2,false))',[f.supplier,id(22100+size),route]);
  await db.query("update public.bulk_buyer_accounts set pricing_tier='internal_cost'where id=$1",[account]);
  await f.actor(f.manager);
 }
 const sourcePreview=await f.value('select public.read_shared_pos_source_packages($1)value',[account]);
 const sourceApproval=await f.value('select public.approve_shared_pos_source_packages($1,$2,$3,true,$4)value',[account,id(22290),'Fictional source package review',JSON.stringify(sourcePreview)]);

 if(unpricedStock){
  await db.exec('reset role');const extra=id(22600),variant=id(22601),published=id(22602),publicationRequest=id(22603);
  await db.query("insert into public.products(id,tenant_id,name,slug,classification,status,category_id,public_visible)values($1,$2,'HGH 50 IU','fictional-unpriced-hgh','research_only','active',$3,true)",[extra,f.supplier,category]);
  await db.query("insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by)values($1,$2,'FICTIONAL-UNPRICED-HGH',$3)",[extra,f.supplier,f.manager]);
  await db.query("insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents,status,public_visible)values($1,$2,$3,'FICTIONAL-HGH-S1','Single',1000,'active',true)",[variant,f.supplier,extra]);
  await db.query("insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by)values($1,$2,1,'FICTIONAL-HGH-S1',$3)",[variant,extra,f.manager]);
  const proof={publication_event_id:published,product_id:extra,owner_tenant_id:f.supplier,actor_user_id:f.manager,snapshot:{}};
  await db.query("insert into public.fulfillment_access_request_receipts(actor_user_id,request_id,action,payload,result)values($1,$2,'product_catalog_ready',$3,$4)",[f.manager,publicationRequest,JSON.stringify({owner_tenant_id:f.supplier,product_id:extra,snapshot:{},review:{}}),JSON.stringify(proof)]);
  await db.query("insert into app_private.fulfillment_product_publication_events values($1,$2,$3,$4,$5,'{}','{}',$6,now())",[published,f.supplier,extra,f.manager,publicationRequest,JSON.stringify(proof)]);
  await f.actor(f.manager);
  const extraReceipt=await f.value('select public.receive_fulfillment_product_packages($1,$2,$3,$4,$5)value',[f.supplier,f.provider,location,JSON.stringify({variant_id:variant,receiving_reference:'FICTIONAL-UNPRICED-STOCK',supplier_lot_number:'FICTIONAL-HGH-LOT',manufactured_at:'2026-01-01',expires_at:'2029-01-01',package_count:11}),id(22604)]);
  const extraQuality=await f.value('select public.read_fulfillment_package_quality($1,$2,$3,$4)value',[f.supplier,f.provider,location,extraReceipt.receipt_id]);
  await f.value('select public.review_fulfillment_package_quality($1,$2,$3,$4,$5,$6,$7)value',[f.supplier,f.provider,location,extraReceipt.receipt_id,extraQuality.batch_updated_at,JSON.stringify({decision:'release',inspection_reference:'FICTIONAL-HGH-QC',review_notes:'Synthetic unpriced-stock fixture',package_count:11,identity_checked:true,condition_checked:true,expiry_checked:true}),id(22605)]);
 }
 return{...f,product,location,receipt,account,sourceApproval};
}
