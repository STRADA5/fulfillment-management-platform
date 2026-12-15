import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {PGlite} from '@electric-sql/pglite';import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';import {seedCompanyPriceEditor,editorId as id} from './helpers/company-price-editor-fixture.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
try{
 const f=await seedCompanyPriceEditor(db,{beforeEditor:async d=>{await d.exec(readFileSync('supabase/proposed-opening-inventory-review.sql','utf8'));await d.exec(readFileSync('supabase/proposed-inventory-categories.sql','utf8'));}});
 for(const p of ['proposed-company-product-creation.sql','proposed-company-product-publication.sql'])await db.exec(readFileSync('supabase/'+p,'utf8'));
 if(process.env.SECTION_MAIN_REHEARSAL==='1')await db.exec(JSON.parse(readFileSync('tmp/peptide-sections-main-source.json','utf8')).definition);
 await db.exec(readFileSync(process.env.SECTION_MAIN_REHEARSAL==='1'?'tmp/peptide-sections-hosted-migration.sql':'supabase/proposed-peptide-sections.sql','utf8'));
 const data=JSON.parse(readFileSync('src/lib/fulfillment-inventory/peptide-sections.json','utf8'));
 for(const x of data.source_assignments){const actual=await f.value('select app_private.peptide_product_section($1) value',[x.name]);assert.equal(actual,/Cagrilintide/i.test(x.name)?'weight-management':x.section);checks++;}
 for(let n=0;n<54;n++){
  const name=n===53?'Cagrilintide':n===52?'BPC-157':n===51?'NAD+':'Fictional unknown '+n;
  await db.query("insert into public.products(id,tenant_id,name,slug,classification)values($1,$2,$3,$4,'other_regulated')",[id(500+n),f.client,name,'fictional-'+n]);
  await db.query('insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by)values($1,$2,$3,$4)',[id(500+n),f.client,'S'+n,f.clientOwner]);
 }
 await f.actor(f.clientOwner);const first=await f.value("select public.read_fulfillment_product_setup_v3($1,1,'all','all') value",[f.client]);
 assert.equal(first.total,54);assert.equal(first.products.length,50);assert.deepEqual(first.products.slice(0,3).map(p=>p.name),['Cagrilintide','BPC-157','NAD+']);checks+=3;
 const next=await f.value("select public.read_fulfillment_product_setup_v3($1,2,'all','all') value",[f.client]);assert.equal(next.products.length,4);assert.equal(new Set([...first.products,...next.products].map(x=>x.product_id)).size,54);checks+=2;
 const weight=await f.value("select public.read_fulfillment_product_setup_v3($1,1,'all','weight-management') value",[f.client]);assert.equal(weight.total,1);assert.equal(weight.products[0].name,'Cagrilintide');checks+=2;
 await assert.rejects(()=>f.value("select public.read_fulfillment_product_setup_v3($1,1,'all','made-up') value",[f.client]),e=>e.code==='22023');checks++;
 await f.actor(f.outsider);await assert.rejects(()=>f.value('select public.read_fulfillment_product_setup_v3($1) value',[f.client]),e=>e.code==='42501');checks++;
 await db.exec('reset role');assert.equal(await f.value("select has_function_privilege('anon','public.read_fulfillment_product_setup_v3(uuid,integer,text,text)','execute') value"),false);assert.equal(await f.value("select has_function_privilege('authenticated','app_private.peptide_product_section(text)','execute') value"),false);checks+=2;
 for(const table of ['orders','batches','payment_transactions','fulfillment_stock_ledger']){assert.equal(Number(await f.value('select count(*) value from public.'+table)),0);checks++;}
 console.log(JSON.stringify({status:'passed',checks,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,message:e.message,code:e.code}));process.exitCode=1;}finally{await db.close();}
