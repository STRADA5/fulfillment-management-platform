import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {prepareQuoteAcceptanceFixture} from './helpers/quote-acceptance-fixture.mjs';
import {buildRemainingReviewedPrices,remainingReviewedRows} from '../../scripts/build-remaining-reviewed-tier-two-prices.mjs';
assert.equal(process.argv.length,2,'Offline fixture accepts no hosted target');
const db=new PGlite({extensions:{pgcrypto}});let checks=0;
try{
 const f=await prepareQuoteAcceptanceFixture(db);
 const sources=(await db.query("select t.slug,s.version binding_version,b.version book_version,md5(b.retail_rows::text)retail_md5,md5(b.wholesale_rows::text)wholesale_md5,md5(b.cost_references::text)cost_md5,jsonb_array_length(b.wholesale_rows)wholesale_count from app_private.fulfillment_selling_price_sellers s join public.tenants t on t.id=s.seller_tenant_id join app_private.fulfillment_selling_price_books b on b.id=s.book_id order by t.slug")).rows;
 const before=(await db.query('select s.seller_tenant_id,b.* from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books b on b.id=s.book_id order by seller_tenant_id')).rows;
 const count=await f.value('select count(*) value from app_private.fulfillment_selling_price_books');
 const bad=structuredClone(sources);bad[1].cost_md5='0'.repeat(32);
 await assert.rejects(()=>db.exec(buildRemainingReviewedPrices(bad)),e=>e.message==='eleven_price_predecessor_changed');checks++;
 await db.exec('rollback');assert.equal(await f.value('select count(*) value from app_private.fulfillment_selling_price_books'),count);checks++;
 const sql=buildRemainingReviewedPrices(sources);await db.exec(sql);
 for(const old of before){
  const now=await f.value('select to_jsonb(b)value from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books b on b.id=s.book_id where s.seller_tenant_id=$1',[old.seller_tenant_id]);
  for(const key of ['retail_rows','cost_references']){assert.deepEqual(now[key],old[key]);checks++;}
  assert.deepEqual(now.wholesale_rows.slice(0,old.wholesale_rows.length),old.wholesale_rows);checks++;
  assert.deepEqual(now.wholesale_rows.slice(old.wholesale_rows.length),remainingReviewedRows);checks++;
 }
 for(const row of remainingReviewedRows){assert.equal(row.tier_2.twelve,row.tier_2.single*11);checks++;}
 assert.equal(remainingReviewedRows.find(x=>x.source_code==='HCG5000V').tier_2.single,4125);checks++;
 assert.equal(remainingReviewedRows.find(x=>x.source_code==='GTT2000P').tier_2.single,8800);checks++;
 const after=await f.value('select count(*) value from app_private.fulfillment_selling_price_books');await db.exec(sql);assert.equal(await f.value('select count(*) value from app_private.fulfillment_selling_price_books'),after);checks++;
 for(const t of ['orders','batches','payment_transactions','fulfillment_stock_ledger']){assert.equal(Number(await f.value('select count(*)value from public.'+t)),0);checks++;}
 console.log(JSON.stringify({status:'passed',checks,hosted:false,stock_changed:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
