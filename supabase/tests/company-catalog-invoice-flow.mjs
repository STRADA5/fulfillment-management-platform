// Actual quote/order/invoice routines, disposable local data only.
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync} from 'node:fs';
import {seedApprovedSellingFixture} from './helpers/approved-selling-fixture.mjs';
import {id} from './helpers/pos-processor-fixture.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 const f=await seedApprovedSellingFixture(db);await f.root();
 for(const file of ['proposed-resale-material-options.sql','proposed-supplier-cost-privacy.sql','proposed-company-price-editor.sql','proposed-company-catalog-editor.sql'])await db.exec(readFileSync('supabase/'+file,'utf8'));
 await f.actor(f.owner);const quoted=await f.quote();
 const sale=await f.value("select public.begin_pos_online_sale($1,1,$2,'fictional@example.test',$3) value",[quoted.quote_id,f.stripe,id(94000)]);
 await f.root();const order=await f.value('select order_id value from public.pos_sales where id=$1',[sale.sale_id]);
 await f.actor(f.owner);const preview=await f.value('select public.read_fulfillment_order_invoice($1,$2) value',[f.tenant,order]);
 const invoice=await f.value('select public.issue_fulfillment_order_invoice($1,$2,$3,$4) value',[f.tenant,order,JSON.stringify(preview.source),id(94001)]);
 const waiting=await f.quote('retail',id(94002));
 const edit={section:'retail',index:0,operation:'edit',details:{source_code:'FIXED',name:'Corrected fictional name',specification:'Different identity'}};
 await assert.rejects(()=>f.value('select public.save_company_catalog_revision($1,$2,1,$3,$4) value',[f.tenant,f.book,id(94003),JSON.stringify(edit)]),e=>e.code==='23514');checks++;
 edit.details.specification=(await f.value('select public.read_approved_pos_prices($1) value',[f.tenant])).retail_rows[0].specification;
 edit.details.source_code=(await f.value('select public.read_approved_pos_prices($1) value',[f.tenant])).retail_rows[0].source_code;
 const saved=await f.value('select public.save_company_catalog_revision($1,$2,1,$3,$4) value',[f.tenant,f.book,id(94003),JSON.stringify(edit)]);
 await assert.rejects(()=>f.value("select public.begin_pos_online_sale($1,1,$2,'fictional@example.test',$3) value",[waiting.quote_id,f.stripe,id(94004)]),e=>e.code==='40001');checks++;
 const remove={section:'retail',index:0,operation:'remove',details:null};
 const hidden=await f.value('select public.save_company_catalog_revision($1,$2,2,$3,$4) value',[f.tenant,saved.book_id,id(94005),JSON.stringify(remove)]);
 const hiddenPrices=await f.value('select public.read_approved_pos_prices($1) value',[f.tenant]);eq(hiddenPrices.variants[0].retail,null);
 remove.operation='restore';const restored=await f.value('select public.save_company_catalog_revision($1,$2,3,$3,$4) value',[f.tenant,hidden.book_id,id(94006),JSON.stringify(remove)]);
 const fresh=await f.quote('retail',id(94007),{book:restored.book_id,version:4,subtotal:8400});eq(fresh.subtotal_cents,8400);
 eq((await f.value('select public.read_fulfillment_order_invoice($1,$2) value',[f.tenant,order])),invoice);
 await f.root();eq(await f.value('select subtotal_cents value from public.orders where id=$1',[order]),8400);
 eq(await f.value('select quantity_available value from public.batches where id=$1',[f.batch]),18);
 eq(Number(await f.value('select count(*) value from public.orders')),1);
 eq(await f.value('select book_id value from app_private.fulfillment_selling_price_variants where variant_id=$1',[f.variant]),restored.book_id);
 console.log(JSON.stringify({status:'passed',checks,hosted:false,old_invoice_and_order_preserved:true,removed_offer_cannot_sell:true,restored_offer_reuses_saved_prices:true}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where,position:e.position,internalPosition:e.internalPosition,internalQuery:e.internalQuery}));process.exitCode=1;}finally{await db.close();}
