// A real disposable transaction cohort: a warehouse box is 100 contents, not
// 100 commercial kits. No external connection or target is accepted.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {prepareSharedPosFixture} from './helpers/shared-pos-fixture.mjs';
import {sharedPosSqlHashes} from '../../scripts/shared-pos-sql-scope.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const check=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 const f=await prepareSharedPosFixture(db,{internalCost:true}),id=f.id;await f.actor(f.manager);
 const before=await f.value('select public.read_fulfillment_stock_adjustment($1,$2)value',[f.supplier,f.receipt.batch_id]);
 await f.value('select public.confirm_fulfillment_stock_decrease($1,$2,$3,$4,0,$5,true)value',[f.supplier,f.receipt.batch_id,id(24000),JSON.stringify(before),'Fictional prior cohort stock removed before bulk-box scenario']);
 await db.exec('reset role');const variant=id(24001);
 await db.query("insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents,status,public_visible)values($1,$2,$3,'SYN-SALE-K100','Warehouse box of 100',0,'hidden',false)",[variant,f.supplier,f.product]);
 await db.query("insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by,inventory_only)values($1,$2,100,'SYN-SALE-K100',$3,true)",[variant,f.product,f.manager]);
 await f.actor(f.manager);
 const receipt=await f.value('select public.receive_fulfillment_product_packages($1,$2,$3,$4,$5)value',[f.supplier,f.provider,f.location,JSON.stringify({variant_id:variant,receiving_reference:'FICTIONAL-BOX-100',supplier_lot_number:'FICTIONAL-BOX-LOT',manufactured_at:null,expires_at:'2029-01-01',package_count:1}),id(24002)]);
 const quality=await f.value('select public.read_fulfillment_package_quality($1,$2,$3,$4)value',[f.supplier,f.provider,f.location,receipt.receipt_id]);
 await f.value('select public.review_fulfillment_package_quality($1,$2,$3,$4,$5,$6,$7)value',[f.supplier,f.provider,f.location,receipt.receipt_id,quality.batch_updated_at,JSON.stringify({decision:'release',inspection_reference:'FICTIONAL-BOX-QC',review_notes:'Fictional bulk source',package_count:1,identity_checked:true,condition_checked:true,expiry_checked:true}),id(24003)]);
 await f.actor(f.clientOwner);const catalog=await f.value('select public.read_shared_pos_catalog($1)value',[f.client]);
 check(catalog.stock.rows[0].units_per_pack,100);check(catalog.stock.rows[0].packages_available,1);check(catalog.price_stock_links.find(x=>x.mode==='tier_2'&&x.source_index===0).available_units,100);
 const input={book_id:catalog.setup.book_id,binding_version:catalog.setup.binding_version,price_mode:'tier_2',customer_name:'Fictional bulk source customer',customer_email:null,reviewed:true,lines:[{source_index:0,units_per_pack:1,quantity:1,backorder:false}]};
 const review=await f.value('select public.review_shared_pos_sale($1,$2)value',[f.client,JSON.stringify(input)]),sale=await f.value('select public.issue_shared_pos_sale($1,$2,$3)value',[f.client,id(24004),JSON.stringify(review)]);
 check(sale.total_cents,500);check(sale.holds[0].requested_units,1);
 await f.actor(f.manager);const work=await f.value("select public.shared_pos_stock_work($1,$2,$3,'work')value",[sale.sale_id,f.supplier,sale.holds[0].hold_id]);
 check(work.manifest.source_packages[0].pack_size,100);check(work.manifest.source_packages[0].input_packages,1);check(work.manifest.remaining_singles[0].single_units,99);
 const physical={manifest:work.manifest,unopened_packages:{[receipt.batch_id]:0},outputs_counted:{1:100},output_expiry:'2029-01-01',reference:'FICTIONAL-BOX-ASSEMBLY',physically_assembled:true,lot_positions_verified:true,unopened_condition_checked:true};
 const assembled=await f.value("select public.shared_pos_stock_work($1,$2,$3,'complete',$4,$5)value",[sale.sale_id,f.supplier,sale.holds[0].hold_id,id(24005),JSON.stringify(physical)]);
 check(assembled.completion.outputs.map(o=>o.packages).sort((a,b)=>a-b),[1,99]);
 await db.exec('reset role');const member=id(24006);
 await db.query("insert into public.fulfillment_provider_members(id,provider_id,user_id,role,created_by)values($1,$2,$3,'provider_manager',$4)",[member,f.provider,f.sales,f.manager]);
 await f.actor(f.manager);await f.value("select public.set_fulfillment_location_assignment($1,'provider',$2,'manager','active',null,$3)value",[f.location,member,id(24007)]);
 await f.actor(f.sales);await f.value("select public.shared_pos_stock_work($1,$2,$3,'inspect',$4,$5)value",[sale.sale_id,f.supplier,sale.holds[0].hold_id,id(24008),JSON.stringify({outputs_counted:Object.fromEntries(assembled.completion.outputs.map(o=>[o.batch_id,o.packages])),reference:'FICTIONAL-BOX-INDEPENDENT-QC',trace_checked:true,expiry_checked:true,condition_checked:true})]);
 await f.actor(f.manager);const allocationReview=await f.value('select public.read_shared_pos_allocation_review($1,$2)value',[sale.sale_id,f.supplier]);
 const allocated=await f.value('select public.allocate_shared_pos_stock($1,$2,$3,$4,$5,true)value',[sale.sale_id,f.supplier,id(24009),JSON.stringify(allocationReview),'Fictional single from box allocation']);
 check(allocated.outputs.reduce((sum,o)=>sum+o.allocated_packages*o.size,0),1);
 await db.exec('reset role');check(Number(await f.value('select sum(s.quantity_on_hand*p.units_per_pack)value from public.fulfillment_stock_balances s join public.batches b on b.id=s.batch_id join app_private.fulfillment_variant_packs p on p.variant_id=b.variant_id where b.product_id=$1',[f.product])),99);
 check(Number(await f.value('select count(*)value from public.payment_transactions')),0);
 writeFileSync('tmp/shared-pos-bulk-source-proof.json',JSON.stringify({status:'passed',checks,synthetic_only:true,sql:sharedPosSqlHashes()},null,2));console.log(JSON.stringify({status:'passed',checks,synthetic_only:true}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
