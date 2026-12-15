// Fictional companies only, in a disposable embedded PostgreSQL database.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {seedCompanyPriceEditor,editorId as id} from './helpers/company-price-editor-fixture.mjs';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const check=(v,m)=>{assert.ok(v,m);checks++;};const denied=async(fn,code)=>{await assert.rejects(fn,e=>e.code===code);checks++;};
try{
 const f=await seedCompanyPriceEditor(db,{beforeEditor:async d=>{await d.exec(readFileSync('supabase/proposed-opening-inventory-review.sql','utf8'));await d.exec(readFileSync('supabase/proposed-inventory-categories.sql','utf8'));}});
 if(process.env.COMPANY_PRODUCT_MAIN_REHEARSAL==='1'){
  for(const fn of JSON.parse(readFileSync('tmp/company-product-main-prerequisites.json','utf8')))await db.exec(fn.definition);
  await db.exec(readFileSync('tmp/company-product-hosted-migration.sql','utf8'));
 }else{
  await db.exec(readFileSync('supabase/proposed-company-product-creation.sql','utf8'));
  await db.exec(readFileSync('supabase/proposed-company-product-publication.sql','utf8'));
 }
 if(process.env.COMPANY_CATALOG_REHEARSAL==='1')await db.exec(readFileSync('supabase/proposed-company-catalog-editor.sql','utf8'));
 const data={name:'Fictional lotion',family_code:'LOTION',category:'cosmetics',classification:'cosmetic',unit_label:'Bottle',unit_cost_cents:300,specification:'Fictional product only',requires_age_gate:false,reviewed:true,
  packs:[{units_per_pack:1,retail_cents:900,tier_2_cents:700,tier_3_cents:600},{units_per_pack:6,retail_cents:5000,tier_2_cents:4000,tier_3_cents:3500}]};
 const add=(tenant,book,version,request,d=data)=>f.value('select public.add_fulfillment_company_product($1,$2,$3,$4,$5) value',[tenant,book,version,request,JSON.stringify(d)]);
 await f.actor(f.sales);await denied(()=>add(f.client,f.book,1,id(100)),'42501');
 await f.actor(f.manager);const saved=await add(f.supplier,f.book,1,id(101));check(saved.product.variants.length===2&&saved.product.status==='draft','product and selected packages saved as a draft');
 check(saved.product.item_settings.category==='cosmetics'&&saved.product.item_settings.tax_treatment==='taxable','category and existing tax treatment saved with product');
 check(saved.unit_cost_cents===300&&saved.unit_label==='Bottle','per-unit purchase cost and selling unit retained');
 check(saved.product.variants[0].name==='Bottle'&&saved.product.variants[1].name==='Kit of 6 · Bottle','package labels use the selected selling unit');
 assert.deepEqual(await add(f.supplier,f.book,1,id(101)),saved);checks++;
 await denied(()=>add(f.supplier,f.book,1,id(101),{...data,unit_cost_cents:301}),'23505');
 await denied(()=>add(f.supplier,f.book,1,id(102)),'40001');
 const supplierPrices=await f.value('select public.read_approved_pos_prices($1) value',[f.supplier]);
 check(supplierPrices.retail_rows[saved.retail_index].prices.single===900,'new retail price is linked into the company book');
 check(supplierPrices.wholesale_rows[saved.wholesale_index].tier_2.six===4000,'whole-kit wholesale prices are exact');
 check(supplierPrices.variants.filter(v=>saved.product.variants.some(p=>p.variant_id===v.variant_id)).every(v=>v.retail&&v.tier_2&&v.tier_3),'every new sale pack is linked to all supplied prices');
 check(supplierPrices.cost_references[saved.retail_index].actual_cost_ten_cents===3000,'unit cost is preserved on a ten-base-unit reference');
 assert.deepEqual(await f.value('select public.read_company_product_receipt($1,$2) value',[f.supplier,id(101)]),saved);checks++;
 await f.actor(f.clientOwner);const setup=await f.value('select public.read_company_product_creation_setup($1) value',[f.client]);
 const clientData={...data,name:'Fictional medical supplies',family_code:'MEDICAL',category:'medical-supplies',classification:'other_regulated',unit_label:'Box',packs:[{units_per_pack:1,retail_cents:1000,tier_2_cents:null,tier_3_cents:null}]};
 const clientSaved=await add(f.client,setup.book_id,setup.binding_version,id(103),clientData);
 const clientPrices=await f.value('select public.read_approved_pos_prices($1) value',[f.client]);check(clientPrices.cost_references.length===0&&!clientPrices.can_view_costs,'client product cannot expose Fulfillment source costs');
 check(clientSaved.wholesale_index===null,'no wholesale tier is invented when the company supplies retail only');
 const profile=await f.value('select public.read_company_price_editor($1) value',[f.client]);check(profile.cost_profiles[0].cost_cents===3000,'client manager retains its own recorded cost separately');
 await denied(()=>f.value('select public.read_company_product_receipt($1,$2) value',[f.supplier,id(101)]),'42501');
 await db.exec('reset role');
 check(Number(await f.value('select count(*) value from public.products'))===2,'retries cannot create duplicate products');
 check(Number(await f.value('select count(*) value from app_private.fulfillment_selling_price_variants where seller_tenant_id=$1',[f.client]))===1,'client mapping is scoped to its own product');
 for(const t of ['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number(await f.value('select count(*) value from public.'+t))===0,'creation does not mutate '+t);
 await f.actor(f.clientOwner);const latest=await f.value('select public.read_company_product_creation_setup($1) value',[f.client]);
 await denied(()=>add(f.client,latest.book_id,latest.binding_version,id(104),{...clientData,family_code:'BAD',packs:[{units_per_pack:1,retail_cents:0,tier_2_cents:null,tier_3_cents:null}]}),'22023');
 await db.exec('reset role');check(Number(await f.value('select count(*) value from public.products'))===2,'invalid prices roll back the entire setup');
 const {ProductPublicationSnapshotSchema}=loadProduction('lib/fulfillment-inventory/product-publication-contracts.ts');
 const readReview=(tenant,product)=>f.value('select public.read_fulfillment_product_publication($1,$2) value',[tenant,product]);
 const confirm=(tenant,product,snapshot,request)=>f.value('select public.mark_fulfillment_product_catalog_ready($1,$2,$3,$4,$5) value',[tenant,product,JSON.stringify(snapshot),JSON.stringify({reference:'FICTIONAL-CATALOG-REVIEW',notes:'Synthetic product and exact approved package prices checked',identity_checked:true,prices_checked:true,compliance_checked:true,...(snapshot.specification?{specification_checked:true,specification_visibility:'staff_only'}:{})}),request]);
 await f.actor(f.manager);const supplierReview=await readReview(f.supplier,saved.product.product_id);
 check(ProductPublicationSnapshotSchema.safeParse(supplierReview).success&&supplierReview.pricing_mode==='approved_book','supplier catalog review uses the exact approved book without legacy setup');
 check(supplierReview.packs.every(p=>p.approved_selling_prices.retail_cents>0),'each reviewed supplier pack has a verified selling price');
 check(!JSON.stringify(supplierReview).includes('actual_cost')&&!JSON.stringify(supplierReview).includes('cost_cents'),'catalog review contains selling prices and no private cost fields');
 const supplierReady=await confirm(f.supplier,saved.product.product_id,supplierReview,id(108));check(supplierReady.status==='product_catalog_ready','provider-company catalog confirmation uses its actual manager authority');
 await f.actor(f.clientOwner);await denied(()=>readReview(f.supplier,saved.product.product_id),'42501');
 const before=await readReview(f.client,clientSaved.product.product_id);check(ProductPublicationSnapshotSchema.safeParse(before).success,'client catalog snapshot validates with optional wholesale prices absent');
 const currentBook=await f.value('select public.read_approved_pos_prices($1) value',[f.client]);
 const row=currentBook.retail_rows[clientSaved.retail_index],clientProfile=(await f.value('select public.read_company_price_editor($1) value',[f.client])).cost_profiles[0];
 const changedRow={source_code:row.source_code,name:row.name,specification:row.specification,prices:{...row.prices,single:1100}};
 await f.save(f.client,currentBook.book_id,latest.binding_version,id(105),{retail_index:clientSaved.retail_index,wholesale_index:null,retail:changedRow,wholesale:null,cost_cents:3000,cost_version:clientProfile.version,behavior:'manual',rules:{retail:{...clientProfile.rules.retail,single:{numerator:1100,denominator:3000,fee_cents:0}},tier_2:null,tier_3:null,materials:null}});
 await denied(()=>confirm(f.client,clientSaved.product.product_id,before,id(106)),'40001');
 const reviewed=await readReview(f.client,clientSaved.product.product_id);check(reviewed.packs[0].approved_selling_prices.retail_cents===1100&&reviewed.packs[0].price_cents===1000,'catalog review uses revised selling prices while preserving the original base/reference');
 const ready=await confirm(f.client,clientSaved.product.product_id,reviewed,id(107));check(ready.status==='product_catalog_ready'&&!ready.inventory_changed&&!ready.catalog_assigned,'review activates definitions without inventing stock or buyer assignments');
 check((await confirm(f.client,clientSaved.product.product_id,reviewed,id(107))).publication_event_id===ready.publication_event_id,'catalog confirmation retry returns the same immutable event');
 await f.actor(f.sales);await denied(()=>confirm(f.client,clientSaved.product.product_id,reviewed,id(107)),'42501');
 await db.exec('reset role');check(await f.value('select status value from public.products where id=$1',[clientSaved.product.product_id])==='active','the reviewed client product is active');
 check(Number(await f.value('select count(*) value from app_private.organization_pricing_settings'))===0,'approved-book catalog review does not create or change legacy pricing settings');
 console.log(JSON.stringify({status:'passed',checks,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where,position:e.position}));process.exitCode=1;}finally{await db.close();}
