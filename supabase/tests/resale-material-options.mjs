// Real disposable local PostgreSQL, fictional stock only. No hosted URL accepted.
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync} from 'node:fs';
import {seedApprovedSellingFixture} from './helpers/approved-selling-fixture.mjs';
import {id} from './helpers/pos-processor-fixture.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;},denied=async(fn,code)=>{await assert.rejects(fn,e=>e.code===code);checks++;};
try{
 const f=await seedApprovedSellingFixture(db),{root,actor,value}=f;await root();
 await db.exec(readFileSync('supabase/proposed-resale-material-options.sql','utf8'));
 const book=id(94000),product=id(94001),variant=id(94002),batch=id(94003);
 await db.query("insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)values($1,$2,2,$3,'[]','[{\"actual_cost_ten_cents\":1000}]',repeat('b',64),'Fictional all-column approval',$4)",[book,f.tenant,JSON.stringify([{source_code:'FIC',name:'Fictional product',specification:'Fictional only',prices:{...f.prices.retail,ten:null},material_prices:{six:6000,twelve:11000}}]),f.owner]);
 await db.query('update app_private.fulfillment_selling_price_sellers set book_id=$1,version=2 where seller_tenant_id=$2',[book,f.tenant]);
 await db.query('update app_private.fulfillment_selling_price_variants set book_id=$1,version=2 where variant_id=$2',[book,f.variant]);
 await db.query("insert into public.products(id,tenant_id,name,slug,classification,status)values($1,$2,'Fictional kit with materials','fictional-materials','cosmetic','active')",[product,f.tenant]);
 await db.query("insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents,status)values($1,$2,$3,'FIC-MAT6','Kit of 6',1,'active')",[variant,f.tenant,product]);
 await db.query("insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by)values($1,$2,'FICMAT',$3)",[product,f.tenant,f.owner]);
 await db.query("insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by)values($1,$2,6,'FIC-MAT6',$3)",[variant,product,f.owner]);
 await db.query("insert into app_private.fulfillment_selling_price_variants(variant_id,seller_tenant_id,book_id,retail_index,pack_count,offer_kind,approval_reference)values($1,$2,$3,0,6,'with_materials','Fictional distinct package')",[variant,f.tenant,book]);
 const price=(v=variant,mode='retail')=>value('select app_private.approved_selling_variant_price($1,$2,$3) value',[f.tenant,v,mode]);
 eq(await price(),null); // A normal package cannot silently include materials.
 await db.query("update public.product_variants set option_values='{\"fulfillment_offer_kind\":\"with_materials\"}' where id=$1",[variant]);
 eq((await price()).unit_price_cents,6000);eq((await price()).offer_kind,'with_materials');eq(await price(variant,'tier_2'),null);eq((await price(f.variant)).unit_price_cents,4200);
 await db.query("insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available)values($1,$2,$3,$4,'FICTIONAL-MAT','available',4,4)",[batch,f.tenant,product,variant]);
 await actor(f.owner);await value('select public.initialize_fulfillment_batch_stock($1,null,$2,$3,$4) value',[f.tenant,f.location,batch,id(94004)]);
 await value("select public.save_fulfillment_item_settings($1,$2,'medical-supplies','taxable',null,0,null,$3) value",[f.tenant,product,id(94005)]);
 const request=id(94006),args={book,version:2,lines:[{variant_id:variant,batch_id:batch,quantity:1}],subtotal:6000};
 const quote=await f.quote('retail',request,args);eq(quote.subtotal_cents,6000);eq((await f.quote('retail',request,args)).quote_id,quote.quote_id);
 await root();eq(await value('select quantity_available value from public.batches where id=$1',[batch]),4);
 const proof=await value('select line_prices value from app_private.fulfillment_approved_pos_quotes where quote_id=$1',[quote.quote_id]);eq(proof[0].offer_kind,'with_materials');
 await db.query("update app_private.fulfillment_selling_price_variants set offer_kind='standard' where variant_id=$1",[variant]);await actor(f.owner);
 await denied(()=>value("select public.begin_pos_online_sale($1,1,$2,'fictional@example.test',$3) value",[quote.quote_id,f.stripe,id(94007)]),'40001');
 await root();eq(Number(await value('select count(*) value from public.pos_sales')),0);eq(await value('select quantity_available value from public.batches where id=$1',[batch]),4);
 await db.query("update app_private.fulfillment_selling_price_variants set offer_kind='with_materials' where variant_id=$1",[variant]);await actor(f.owner);
 const sale=await value("select public.begin_pos_online_sale($1,1,$2,'fictional@example.test',$3) value",[quote.quote_id,f.stripe,id(94008)]);
 const invoice=(await value('select public.read_fulfillment_order_invoice($1,$2) value',[f.tenant,sale.order_id])).source;
 eq(invoice.subtotal_cents,6000);eq(invoice.lines[0].name.includes('with materials'),true);
 await root();eq(await value('select quantity_available value from public.batches where id=$1',[batch]),3);eq(await value('select quantity_available value from public.batches where id=$1',[f.batch]),20);
 console.log(JSON.stringify({status:'passed',checks,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
