import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {PGlite} from '@electric-sql/pglite';import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';import {seedCompanyPriceEditor} from './helpers/company-price-editor-fixture.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
try{
 const f=await seedCompanyPriceEditor(db);
 await db.query("update public.tenants set name='Strada Vitality',slug='strada-vitality' where id=$1",[f.client]);
 const snapshot=()=>f.value("select jsonb_build_object('books',(select jsonb_agg(to_jsonb(x) order by id)from app_private.fulfillment_selling_price_books x),'orders',(select count(*)from public.orders),'stock',(select count(*)from public.fulfillment_stock_ledger),'members',(select jsonb_agg(to_jsonb(x)order by id)from public.fulfillment_client_members x)) value");
 const before=await snapshot();await db.exec(readFileSync('supabase/proposed-vitality-top-tier-sheet.sql','utf8'));assert.deepEqual(await snapshot(),before);checks++;
 await db.exec(readFileSync('supabase/proposed-top-tier-catalog-filter.sql','utf8'));
 await f.actor(f.clientOwner);const sheet=await f.value('select public.read_vitality_top_tier_sheet($1) value',[f.client]);
 assert.equal(sheet.plan_name,'Top Tier');assert.equal(sheet.rows.length,123);assert.equal(sheet.checkout_configured,false);checks+=3;
 const find=(code,spec)=>sheet.rows.find(r=>r.source_code===code&&r.specification===spec);
 assert.deepEqual(find('RT','20 mg').prices,{single:4400,six:20500,ten:39000,twelve:42500});assert.deepEqual(find('TR','30 mg').prices,{single:2442,six:12500,ten:19400,twelve:22500});checks+=2;
 for(const n of [24,36,50]){const r=find('H'+n,n+' IU');assert.ok(r);assert.equal(r.prices.single,n*110);assert.equal(r.prices.twelve,n*110*11);checks+=3;}
 for(const code of ['H6','H10','H12','H15','H40','EL2','MZ5','MZ10','LC120']){assert.equal(sheet.rows.some(r=>r.source_code===code),false);checks++;}
 assert.equal(JSON.stringify(sheet).includes('actual_cost'),false);assert.equal(Object.hasOwn(sheet,'minimum_order_cents'),false);checks+=2;
 await db.exec('reset role');
 const retired=['SUR10','AP2','AP5','AICAR','TSM2','G25','G210','G65','G610','DS2','DS5'];
 const rows=sheet.rows.filter(r=>retired.includes(r.source_code)).map(r=>({source_code:r.source_code,name:r.name,specification:r.specification,tier_2:r.prices,tier_3:r.prices,catalog_status:'removed'}));
 const next='fae90000-0000-4000-8000-000000000999';
 await db.query("insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by) select $1,owner_tenant_id,2,retail_rows,$2,cost_references,repeat('c',64),'Fictional retirements',approved_by from app_private.fulfillment_selling_price_books where id=$3",[next,JSON.stringify(rows),f.book]);
 await db.query('update app_private.fulfillment_selling_price_sellers set book_id=$1 where seller_tenant_id=$2',[next,f.client]);
 await f.actor(f.clientOwner);const filtered=await f.value('select public.read_vitality_top_tier_sheet($1) value',[f.client]);
 assert.equal(filtered.rows.length,112);for(const code of retired)assert.equal(filtered.rows.some(r=>r.source_code===code),false);checks+=12;
 assert.ok(filtered.rows.some(r=>r.source_code==='DS10'));assert.ok(filtered.rows.some(r=>r.source_code==='H50'));checks+=2;
 assert.equal(filtered.version,sheet.version);assert.equal(filtered.checkout_configured,false);checks+=2;
 await assert.rejects(()=>f.value('select rows value from app_private.fulfillment_named_price_sheets'),e=>e.code==='42501');checks++;
 await f.actor(f.outsider);await assert.rejects(()=>f.value('select public.read_vitality_top_tier_sheet($1) value',[f.client]),e=>e.code==='42501');checks++;
 await db.exec('reset role');await assert.rejects(()=>db.exec("update app_private.fulfillment_named_price_sheets set version=2"),e=>e.message==='fulfillment_immutable_record');checks++;
 assert.equal(await f.value("select has_function_privilege('anon','public.read_vitality_top_tier_sheet(uuid)','execute') value"),false);checks++;
 assert.equal(await f.value("select count(*)::int value from app_private.fulfillment_named_price_sheets"),1);checks++;
 console.log(JSON.stringify({status:'passed',checks,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,message:e.message,code:e.code}));process.exitCode=1;}finally{await db.close();}
