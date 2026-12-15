// Fictional in-memory PostgreSQL. Never accepts a hosted target.
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {prepareQuoteAcceptanceFixture} from './helpers/quote-acceptance-fixture.mjs';
import {buildCoverage,coveragePrices} from '../../scripts/build-inventory-tier-two-coverage.mjs';
assert.equal(process.argv.length,2);
const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const check=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 const f=await prepareQuoteAcceptanceFixture(db);const id=f.id;
 const readBooks=async()=>(await db.query('select t.slug,s.version binding_version,b.version book_version,md5(b.retail_rows::text)retail_md5,md5(b.wholesale_rows::text)wholesale_md5,md5(b.cost_references::text)cost_md5,jsonb_array_length(b.wholesale_rows)wholesale_count,s.seller_tenant_id,b.* from app_private.fulfillment_selling_price_sellers s join public.tenants t on t.id=s.seller_tenant_id join app_private.fulfillment_selling_price_books b on b.id=s.book_id order by t.slug')).rows;
 const product=id(8900);await db.query("insert into public.products(id,tenant_id,name,slug,classification,status)values($1,$2,'Fictional linked product','fictional-linked','research_only','draft')",[product,f.supplier]);
 for(const [i,b]of (await readBooks()).entries()){
  const retail=[b.retail_rows[0],{...b.retail_rows[1],source_code:'NEW'},...(i===0?[{...b.retail_rows[1],source_code:'NEW2',name:'Second fictional supply'}]:[])];
  await db.query("insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)values($1,$2,2,$3,$4,$5,repeat('c',64),'Fictional coverage predecessor',$6)",[id(8910+i),b.owner_tenant_id,JSON.stringify(retail),JSON.stringify(b.wholesale_rows),JSON.stringify([{actual_cost_ten_cents:1000},{actual_cost_ten_cents:2000}]),f.manager]);
  await db.query('update app_private.fulfillment_selling_price_sellers set book_id=$1,version=2 where seller_tenant_id=$2',[id(8910+i),b.seller_tenant_id]);
 }
 for(const [i,n]of [1,6,10,12].entries()){
  await db.query("insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents,status)values($1,$2,$3,$4,'Fictional pack',1000,'active')",[id(8920+i),f.supplier,product,'COVERAGE-'+n]);
  await db.query("insert into app_private.fulfillment_selling_price_variants(variant_id,seller_tenant_id,book_id,retail_index,wholesale_index,pack_count,approval_reference)values($1,$2,$3,1,null,$4,'Fictional existing Retail identity')",[id(8920+i),f.supplier,id(8910),n]);
 }
 const before=await readBooks(),beforeHistory=await f.value("select jsonb_agg(to_jsonb(b)order by id)value from app_private.fulfillment_selling_price_books b");
 const protectedTables=['orders','batches','payment_transactions','fulfillment_stock_ledger','fulfillment_client_members','products','product_variants'];
 const protect=async()=>Object.fromEntries(await Promise.all(protectedTables.map(async t=>[t,await f.value('select coalesce(jsonb_agg(to_jsonb(x)order by to_jsonb(x)::text),\'[]\')value from public.'+t+' x')])));
 const protectedBefore=await protect();const topBefore=await f.value('select jsonb_agg(to_jsonb(x)order by to_jsonb(x)::text)value from app_private.fulfillment_named_price_sheets x');
 const plans=before.map((b,i)=>({...b,additions:b.retail_rows.slice(1).map((retail,j)=>({retail_index:j+1,retail,row:{source_code:retail.source_code,name:retail.name,specification:retail.specification,sale_unit_label:'Vial',tier_2:coveragePrices(2000),tier_3:{single:null,six:null,ten:null,twelve:null}}})),link_extensions:i===0?[{retail_index:1,addition_offset:0,expected_packs:[1,6,10,12]}]:[]}));
 const bad=structuredClone(plans);bad[1].wholesale_md5='0'.repeat(32);
 await assert.rejects(()=>db.exec(buildCoverage(bad)),/coverage_predecessor_changed/);checks++;await db.exec('rollback');check(await readBooks(),before);
 const badLinks=structuredClone(plans);badLinks[0].link_extensions[0].retail_index=2;badLinks[0].link_extensions[0].addition_offset=1;
 await assert.rejects(()=>db.exec(buildCoverage(badLinks)),/coverage_existing_links_changed/);checks++;await db.exec('rollback');
 const badPresentation=structuredClone(plans);badPresentation[0].additions[0].retail.specification='Wrong presentation';badPresentation[0].additions[0].row.specification='Wrong presentation';
 await assert.rejects(()=>db.exec(buildCoverage(badPresentation)),/coverage_presentation_changed/);checks++;await db.exec('rollback');
 const sql=buildCoverage(plans);await db.exec(sql);
 const after=await readBooks();
 for(const [i,b]of before.entries()){
  for(const k of ['retail_rows','cost_references'])check(after[i][k],b[k]);
  check(after[i].wholesale_rows.slice(0,b.wholesale_rows.length),b.wholesale_rows);
  check(after[i].wholesale_rows.slice(b.wholesale_rows.length),plans[i].additions.map(a=>a.row));
  check(after[i].binding_version,b.binding_version+1);
  check(after[i].wholesale_rows.length-b.wholesale_rows.length,i===0?2:1);
 }
 for(const b of beforeHistory)check(await f.value('select to_jsonb(b)value from app_private.fulfillment_selling_price_books b where id=$1',[b.id]),b);
 const links=(await db.query('select variant_id,book_id,retail_index,wholesale_index,pack_count from app_private.fulfillment_selling_price_variants order by pack_count')).rows;
 check(links.map(l=>l.variant_id),[1,6,10,12].map((_,i)=>id(8920+i)));
 check(links.map(l=>l.wholesale_index),[1,1,1,1]);check(links.every(l=>l.book_id===after[0].id),true);
 check(await protect(),protectedBefore);check(await f.value('select jsonb_agg(to_jsonb(x)order by to_jsonb(x)::text)value from app_private.fulfillment_named_price_sheets x'),topBefore);
 const count=await f.value('select count(*)value from app_private.fulfillment_selling_price_books');await db.exec(sql);check(await f.value('select count(*)value from app_private.fulfillment_selling_price_books'),count);
 check(coveragePrices(16800),{single:9240,six:55440,ten:92400,twelve:101640});check(coveragePrices(7500).twelve,45375);
 assert.throws(()=>coveragePrices(1),/Exact cents/);checks++;
 console.log(JSON.stringify({status:'passed',checks,hosted:false,stock_changed:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}

