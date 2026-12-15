// Disposable local-only fixture, shared with native transaction checks.
import {readFileSync,readdirSync} from 'node:fs';
import {seedProcessorFixture,id} from './pos-processor-fixture.mjs';
export async function seedApprovedSellingFixture(db,{canonicalPackIdentity=false}={}){
 const root=()=>db.exec('reset role'),value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value;
 const actor=async(user)=>{await root();await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:'authenticated'})]);};
 const baseline=readFileSync(new URL('../../migrations/20261015002504_standalone_fulfillment_extraction.sql',import.meta.url),'utf8');
 const f=await seedProcessorFixture({query:(...args)=>db.query(...args),exec:async(sql)=>{
  await db.exec(sql);
  if(sql===baseline)for(const file of readdirSync(new URL('../../migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')&&!n.endsWith('_standalone_fulfillment_extraction.sql')).sort())await db.exec(readFileSync(new URL('../../migrations/'+file,import.meta.url),'utf8'));
 }});
 await root();
 await db.exec("create schema storage;create table storage.buckets(id text primary key,public boolean not null default false);create table storage.objects(bucket_id text,name text,metadata jsonb);alter table storage.objects enable row level security;");
 for(const file of ['proposed-opening-inventory-review.sql','proposed-inventory-categories.sql','proposed-item-tax-quotes-compatible.sql','proposed-client-onboarding.sql','proposed-client-branding.sql','proposed-branded-order-invoices.sql','proposed-customer-directory.sql','proposed-pricing-worksheet.sql','proposed-approved-selling-prices.sql','proposed-approved-pos-pricing-base.sql','proposed-approved-pos-pricing.sql','proposed-approved-invoice-pricing.sql'])
  await db.exec(readFileSync(new URL('../../'+file,import.meta.url),'utf8'));
 const book=id(87000);
 await db.query("insert into public.profiles(id,display_name)values($1,'Fictional POS owner')",[f.owner]);
 await db.query("insert into public.tenant_members(tenant_id,user_id,role,status,access_origin)values($1,$2,'owner','active','tenant')",[f.tenant,f.owner]);
 if(canonicalPackIdentity)await db.query("update public.product_variants set sku='SYNTHETIC-K6'where id=$1",[f.variant]);
 await db.query("insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by)values($1,$2,'SYNTHETIC',$3)",[f.product,f.tenant,f.owner]);
 await db.query("insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by)values($1,$2,6,$3,$4)",[f.variant,f.product,canonicalPackIdentity?'SYNTHETIC-K6':'SYNTHETIC',f.owner]);
 const prices={retail:{single:700,six:4200,ten:7000,twelve:8400},tier_2:{single:500,six:2800,ten:4500,twelve:5000},tier_3:{single:600,six:3500,ten:5500,twelve:6200}};
 await db.query("insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)values($1,$2,1,$3,$4,$5,repeat('a',64),'Fictional approval',$6)",
  [book,f.tenant,JSON.stringify([{source_code:'SYN',name:'Synthetic product',specification:'Synthetic only',prices:prices.retail}]),JSON.stringify([{source_code:'SYN',name:'Synthetic product',specification:'Synthetic only',tier_2:prices.tier_2,tier_3:prices.tier_3}]),JSON.stringify([{actual_cost_ten_cents:1000}]),f.owner]);
 await db.query("insert into app_private.fulfillment_selling_price_sellers(seller_tenant_id,owner_tenant_id,book_id,status,approval_reference)values($1,$1,$2,'active','Fictional approval')",[f.tenant,book]);
 await db.query("insert into app_private.fulfillment_selling_price_variants(variant_id,seller_tenant_id,book_id,retail_index,wholesale_index,pack_count,approval_reference)values($1,$2,$3,0,0,6,'Fictional mapping')",[f.variant,f.tenant,book]);
 await actor(f.owner);
 await value("select public.save_fulfillment_item_settings($1,$2,'medical-supplies','taxable',null,0,null,$3) value",[f.tenant,f.product,id(87001)]);
 let sequence=88000;
 const lines=[{variant_id:f.variant,batch_id:f.batch,quantity:2}];
 const quote=(mode='retail',request=id(sequence++),overrides={})=>{
  const args={lines,discount:0,book,version:1,subtotal:prices[mode]?.six*2,customer:{name:'Fictional walk-up buyer',email:'fictional@example.test'},...overrides};
  return value("select public.pos_quote_approved($1,$2,$3,'local_handover','US','NV',$4,$5,$6,null,$7,$8,$9,$10,$11) value",[f.tenant,f.register,f.location,JSON.stringify(args.lines),args.discount,JSON.stringify(args.customer),mode,args.book,args.version,args.subtotal,request]);
 };
 return{...f,book,prices,lines,quote,actor,root,value};
}
