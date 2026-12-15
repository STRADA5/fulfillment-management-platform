// Real database routines; fictional companies in a disposable local database only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {seedCompanyPriceEditor,editorId as id} from './helpers/company-price-editor-fixture.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const check=(v,m)=>{assert.ok(v,m);checks++;};const denied=async(fn,code)=>{await assert.rejects(fn,e=>e.code===code);checks++;};
try{
 const f=await seedCompanyPriceEditor(db);if(process.env.CATALOG_MAIN_SOURCE_REHEARSAL==='1')for(const fn of JSON.parse(readFileSync('tmp/company-catalog-main-prerequisites.json','utf8')))await db.exec(fn.definition);await db.exec(readFileSync(process.env.CATALOG_GUARDED_REHEARSAL==='1'?'tmp/company-catalog-hosted-migration.sql':'supabase/proposed-company-catalog-editor.sql','utf8'));
 const change=(operation='edit',section='retail',index=0)=>({section,index,operation,details:operation==='edit'?{source_code:'SYN',name:'Corrected fictional supply',specification:'24 IU'}:null});
 const save=(seller,book,version,request,c)=>f.value('select public.save_company_catalog_revision($1,$2,$3,$4,$5) value',[seller,book,version,request,JSON.stringify(c)]);
 for(const actor of [f.sales,f.outsider]){await f.actor(actor);await denied(()=>save(f.client,f.book,1,id(110),change()),'42501');}
 await f.actor(f.clientOwner);const first=await save(f.client,f.book,1,id(111),change());check(first.book_id!==f.book&&first.binding_version===2,'client correction forks its own immutable catalog');
 assert.deepEqual(await save(f.client,f.book,1,id(111),change()),first);checks++;
 await denied(()=>save(f.client,f.book,1,id(111),change('remove')),'23505');await denied(()=>save(f.client,f.book,1,id(112),change()),'40001');
 const own=await f.value('select public.read_approved_pos_prices($1) value',[f.client]);check(own.retail_rows[0].specification==='24 IU'&&own.retail_rows[0].name==='Corrected fictional supply','details corrected');assert.deepEqual(own.retail_rows[0].prices,f.retail[0].prices);checks++;
 check(!own.can_view_costs&&own.cost_references.length===0,'client edits never expose supplier costs');
 await db.exec('reset role');check(await f.value('select book_id value from app_private.fulfillment_selling_price_sellers where seller_tenant_id=$1',[f.supplier])===f.book,'supplier catalog is separate');
 assert.deepEqual(await f.value('select retail_rows value from app_private.fulfillment_selling_price_books where id=$1',[f.book]),f.retail);checks++;
 await f.actor(f.clientOwner);const removed=await save(f.client,first.book_id,2,id(113),change('remove'));const hidden=await f.value('select public.read_approved_pos_prices($1) value',[f.client]);check(hidden.retail_rows.length===2&&hidden.retail_rows[0].catalog_status==='removed'&&hidden.retail_rows[1].specification==='20 mg','removal preserves all indexes and other product identities');assert.deepEqual(hidden.retail_rows[0].prices,f.retail[0].prices);checks++;
 const restored=await save(f.client,removed.book_id,3,id(114),change('restore'));check((await f.value('select public.read_approved_pos_prices($1) value',[f.client])).retail_rows[0].catalog_status==='active','restore is a new reviewed revision');
 await denied(()=>save(f.client,restored.book_id,4,id(115),{...change(),details:{source_code:'SYN',name:'Another label',specification:'20 mg'}}),'23505');
 for(const c of [{...change(),index:-1},{...change(),details:{...change().details,prices:{single:1}}},{...change('remove'),details:{}},{...change(),section:'supplier_cost'}])await denied(()=>save(f.client,restored.book_id,4,id(116),c),'22023');
 await f.actor(f.manager);const master=await save(f.supplier,f.book,1,id(117),change('remove','wholesale'));await f.actor(f.clientOwner);const sheet=await f.value('select public.read_my_supplier_price_sheet($1,$2) value',[f.provider,f.client]);check(sheet.rows.length===0,'removed master row disappears from client assigned purchase sheet');
 await db.exec('reset role');check(await f.value('select book_id value from app_private.fulfillment_client_selling_prices where client_tenant_id=$1',[f.client])===master.book_id,'supplier assignment follows reviewed revision');check(await f.value('select book_id value from app_private.fulfillment_selling_price_sellers where seller_tenant_id=$1',[f.client])===restored.book_id,'independent client resale does not change');
 for(const t of ['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number(await f.value('select count(*) value from public.'+t))===0,'no mutation to '+t);
 check(!await f.value("select has_function_privilege('anon','public.save_company_catalog_revision(uuid,uuid,integer,uuid,jsonb)','EXECUTE') value"),'anonymous writes denied');
 await db.query("update public.fulfillment_client_members set status='disabled' where client_tenant_id=$1 and user_id=$2",[f.client,f.clientOwner]);await f.actor(f.clientOwner);await denied(()=>save(f.client,f.book,1,id(111),change()),'42501');
 console.log(JSON.stringify({status:'passed',checks,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where,position:e.position,internalPosition:e.internalPosition,internalQuery:e.internalQuery}));process.exitCode=1;}finally{await db.close();}
