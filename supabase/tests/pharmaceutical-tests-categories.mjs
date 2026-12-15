// Fictional products in disposable embedded PG. No hosted URL is accepted.
import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {seedCompanyPriceEditor,editorId as id} from './helpers/company-price-editor-fixture.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
try{
 const f=await seedCompanyPriceEditor(db,{beforeEditor:async d=>{await d.exec(readFileSync('supabase/proposed-opening-inventory-review.sql','utf8'));await d.exec(readFileSync('supabase/proposed-inventory-categories.sql','utf8'));}});
 for(const path of ['proposed-company-product-creation.sql','proposed-company-product-publication.sql'])await db.exec(readFileSync('supabase/'+path,'utf8'));
 if(process.env.CATEGORY_MAIN_SOURCE_REHEARSAL==='1')for(const fn of JSON.parse(readFileSync('tmp/pharmaceutical-tests-main-prerequisites.json','utf8')))await db.exec(fn.definition);
 await db.exec(readFileSync(process.env.CATEGORY_GUARDED_REHEARSAL==='1'?'tmp/pharmaceutical-tests-hosted-migration.sql':'supabase/proposed-pharmaceutical-tests-categories.sql','utf8'));
 const data={name:'Fictional category item',family_code:'TEST',category:'tests',classification:'other_regulated',unit_label:'Box',unit_cost_cents:100,specification:'Fictional inventory only',requires_age_gate:false,reviewed:true,packs:[{units_per_pack:1,retail_cents:300,tier_2_cents:null,tier_3_cents:null}]};
 for(const [n,category,label]of[[0,'pharmaceuticals','Pharmaceutical'],[1,'tests','Tests']]){
  await f.actor(f.clientOwner);const setup=await f.value('select public.read_company_product_creation_setup($1) value',[f.client]);
  const saved=await f.value('select public.add_fulfillment_company_product($1,$2,$3,$4,$5) value',[f.client,setup.book_id,setup.binding_version,id(301+n),JSON.stringify({...data,category,family_code:'CAT'+n})]);
  assert.equal(saved.product.item_settings.category,category);assert.equal(saved.product.item_settings.tax_treatment,'review');assert.equal(saved.product.status,'draft');checks+=3;
  await db.exec('reset role');const r=(await db.query('select name,slug from public.product_categories where id=$1',[saved.product.item_settings.category_id])).rows[0];assert.equal(r.name,label);assert.equal(r.slug,category);checks+=2;
 }
 for(const t of ['orders','batches','payment_transactions','fulfillment_stock_ledger']){assert.equal(Number(await f.value('select count(*) value from public.'+t)),0);checks++;}
 await f.actor(f.outsider);await assert.rejects(()=>f.value('select public.read_company_product_creation_setup($1) value',[f.client]),e=>e.code==='42501');checks++;
 console.log(JSON.stringify({status:'passed',checks,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,message:e.message,code:e.code}));process.exitCode=1;}finally{await db.close();}
