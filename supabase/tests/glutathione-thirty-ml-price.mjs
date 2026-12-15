import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {prepareQuoteAcceptanceFixture} from './helpers/quote-acceptance-fixture.mjs';
import {buildGlutThirty,glutThirtyRow} from '../../scripts/build-glutathione-thirty-ml-price.mjs';
assert.equal(process.argv.length,2,'Fictional offline database only');
const db=new PGlite({extensions:{pgcrypto}});let checks=0;const check=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 const f=await prepareQuoteAcceptanceFixture(db);
 const before=(await db.query('select t.slug,s.version binding_version,b.version book_version,md5(b.retail_rows::text)retail_md5,md5(b.wholesale_rows::text)wholesale_md5,md5(b.cost_references::text)cost_md5,jsonb_array_length(b.wholesale_rows)wholesale_count,b.* from app_private.fulfillment_selling_price_sellers s join public.tenants t on t.id=s.seller_tenant_id join app_private.fulfillment_selling_price_books b on b.id=s.book_id order by t.slug')).rows;
 const count=await f.value('select count(*)value from app_private.fulfillment_selling_price_books');
 const bad=structuredClone(before);bad[1].retail_md5='0'.repeat(32);
 await assert.rejects(()=>db.exec(buildGlutThirty(bad)),/eleven_price_predecessor_changed/);checks++;await db.exec('rollback');check(await f.value('select count(*)value from app_private.fulfillment_selling_price_books'),count);
 const sql=buildGlutThirty(before);await db.exec(sql);
 for(const old of before){
  const b=await f.value('select to_jsonb(b)value from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books b on b.id=s.book_id where s.seller_tenant_id=$1',[old.owner_tenant_id]);
  check(b.wholesale_rows.slice(-1),[glutThirtyRow]);check(b.wholesale_rows.slice(0,-1),old.wholesale_rows);check(b.retail_rows,old.retail_rows);check(b.cost_references,old.cost_references);
  const unchanged=await f.value('select to_jsonb(b)value from app_private.fulfillment_selling_price_books b where id=$1',[old.id]);
  for(const k of ['retail_rows','wholesale_rows','cost_references','approval_reference','version'])check(unchanged[k],old[k]);
 }
 const cost=await f.value('select to_jsonb(p)value from app_private.fulfillment_company_cost_profiles p where seller_tenant_id=$1',[f.supplier]);check(cost.cost_cents,22000);check(cost.retail_index,null);check(cost.wholesale_index,before[0].wholesale_count);
 check(Number(await f.value('select count(*)value from app_private.fulfillment_company_cost_profiles where seller_tenant_id=$1',[f.client])),0);
 check(await f.value("select app_private.company_price_rules(22000,$1,$2)value",[JSON.stringify(cost.rules.tier_2),JSON.stringify(glutThirtyRow.tier_2)]),glutThirtyRow.tier_2);
 const saved=await f.value('select count(*)value from app_private.fulfillment_selling_price_events');await db.exec(sql);check(await f.value('select count(*)value from app_private.fulfillment_selling_price_events'),saved);
 for(const table of ['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number(await f.value('select count(*)value from public.'+table)),0);
 console.log(JSON.stringify({status:'passed',checks,hosted:false,stock_posted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
