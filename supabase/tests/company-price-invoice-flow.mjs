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
 for(const file of ['proposed-resale-material-options.sql','proposed-supplier-cost-privacy.sql','proposed-company-price-editor.sql'])await db.exec(readFileSync('supabase/'+file,'utf8'));
 await f.actor(f.owner);const quoted=await f.quote();
 const sale=await f.value("select public.begin_pos_online_sale($1,1,$2,'fictional@example.test',$3) value",[quoted.quote_id,f.stripe,id(94000)]);
 await f.root();const order=await f.value('select order_id value from public.pos_sales where id=$1',[sale.sale_id]);
 await f.actor(f.owner);const preview=await f.value('select public.read_fulfillment_order_invoice($1,$2) value',[f.tenant,order]);
 const invoice=await f.value('select public.issue_fulfillment_order_invoice($1,$2,$3,$4) value',[f.tenant,order,JSON.stringify(preview.source),id(94001)]);
 const waiting=await f.quote('retail',id(94002));
 const old=await f.value('select public.read_approved_pos_prices($1) value',[f.tenant]);
 const retail=old.retail_rows[0],wholesale=old.wholesale_rows[0];
 const identity=r=>({source_code:r.source_code,name:r.name,specification:r.specification});
 const change={retail_index:0,wholesale_index:0,retail:{...identity(retail),prices:{...retail.prices,six:5000}},wholesale:{...identity(wholesale),tier_2:wholesale.tier_2,tier_3:wholesale.tier_3},cost_cents:null,cost_version:0,behavior:'manual',rules:{retail:null,tier_2:null,tier_3:null,materials:null}};
 const saved=await f.value('select public.save_company_price_revision($1,$2,1,$3,$4) value',[f.tenant,f.book,id(94003),JSON.stringify(change)]);
 await assert.rejects(()=>f.value("select public.begin_pos_online_sale($1,1,$2,'fictional@example.test',$3) value",[waiting.quote_id,f.stripe,id(94004)]),e=>e.code==='40001');checks++;
 const fresh=await f.quote('retail',id(94005),{book:saved.book_id,version:2,subtotal:10000});eq(fresh.subtotal_cents,10000);
 eq((await f.value('select public.read_fulfillment_order_invoice($1,$2) value',[f.tenant,order])),invoice);
 await f.root();eq(await f.value('select subtotal_cents value from public.orders where id=$1',[order]),8400);
 eq(await f.value('select quantity_available value from public.batches where id=$1',[f.batch]),18);
 eq(Number(await f.value('select count(*) value from public.orders')),1);
 eq(await f.value('select book_id value from app_private.fulfillment_selling_price_variants where variant_id=$1',[f.variant]),saved.book_id);
 console.log(JSON.stringify({status:'passed',checks,hosted:false,old_invoice_and_order_preserved:true,new_quote_uses_new_prices:true}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
