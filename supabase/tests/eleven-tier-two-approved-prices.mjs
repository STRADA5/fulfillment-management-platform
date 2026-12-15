import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{PGlite}from'@electric-sql/pglite';import{pgcrypto}from'@electric-sql/pglite/contrib/pgcrypto';import{prepareQuoteAcceptanceFixture}from'./helpers/quote-acceptance-fixture.mjs';import{buildElevenPrices}from'../../scripts/build-eleven-tier-two-prices.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}}),rows=JSON.parse(readFileSync('tmp/eleven-tier-two-approved-rows.json','utf8'));let checks=0;const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 const f=await prepareQuoteAcceptanceFixture(db);await db.exec(JSON.parse(readFileSync('tmp/pharma-package-100-patched-functions.json','utf8')).find(x=>x.proname==='create_fulfillment_client_quote').patched+';');const sources=(await db.query("select t.slug,s.version binding_version,b.version book_version,md5(b.retail_rows::text)retail_md5,md5(b.wholesale_rows::text)wholesale_md5,md5(b.cost_references::text)cost_md5,jsonb_array_length(b.wholesale_rows)wholesale_count from app_private.fulfillment_selling_price_sellers s join public.tenants t on t.id=s.seller_tenant_id join app_private.fulfillment_selling_price_books b on b.id=s.book_id order by t.slug")).rows;
 const original=(await db.query('select s.seller_tenant_id,b.* from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books b on b.id=s.book_id order by seller_tenant_id')).rows;
 const count=await f.value('select count(*)value from app_private.fulfillment_selling_price_books'),named=await f.value("select md5(string_agg(to_jsonb(t)::text,''order by to_jsonb(t)::text))value from app_private.fulfillment_named_price_sheets t");
 const bad=structuredClone(rows);bad[0].tier_2.twelve++;assert.throws(()=>buildElevenPrices(sources,bad));checks++;
 const changed=structuredClone(sources);changed[1].wholesale_md5='0'.repeat(32);await assert.rejects(()=>db.exec(buildElevenPrices(changed,rows)),e=>e.message==='eleven_price_predecessor_changed');checks++;await db.exec('rollback');check(await f.value('select count(*)value from app_private.fulfillment_selling_price_books')===count,'second-workspace conflict rolls back the first');
 const sql=buildElevenPrices(sources,rows);await db.exec(sql);
 for(const old of original){
  const current=(await db.query('select b.* from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books b on b.id=s.book_id where s.seller_tenant_id=$1',[old.seller_tenant_id])).rows[0];
  assert.deepEqual(current.retail_rows,old.retail_rows);checks++;assert.deepEqual(current.cost_references,old.cost_references);checks++;
  assert.deepEqual(current.wholesale_rows.slice(0,old.wholesale_rows.length),old.wholesale_rows);checks++;
  assert.deepEqual(current.wholesale_rows.slice(old.wholesale_rows.length),rows);checks++;
  assert.deepEqual(await f.value('select wholesale_rows value from app_private.fulfillment_selling_price_books where id=$1',[old.id]),old.wholesale_rows);checks++;
 }
 const afterCount=await f.value('select count(*)value from app_private.fulfillment_selling_price_books');await db.exec(sql);check(await f.value('select count(*)value from app_private.fulfillment_selling_price_books')===afterCount,'same revision cannot append twice');
 check(await f.value("select md5(string_agg(to_jsonb(t)::text,''order by to_jsonb(t)::text))value from app_private.fulfillment_named_price_sheets t")===named,'approved Top Tier unchanged');
 const s=(await db.query('select s.book_id,s.version from app_private.fulfillment_selling_price_sellers s where s.seller_tenant_id=$1',[f.supplier])).rows[0];
 await f.actor(f.manager);const quote=await f.value('select public.create_fulfillment_client_quote($1,$2,$3,$4,$5,$6)value',[f.supplier,s.book_id,s.version,'tier_2',f.id(9980),JSON.stringify({customer_name:'Fictional customer',customer_email:null,notes:'Offline test only',reviewed:true,lines:[{source_index:sources.find(x=>x.slug==='strada-fulfillment').wholesale_count+8,units_per_pack:100,quantity:1,unit_price_cents:120000}]})]);
 check(quote.subtotal_cents===120000&&quote.lines[0].approved_unit_price_cents===120000,'B12 hundred-ampule box uses exact approved price in quote');
 await db.exec('reset role');for(const t of['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number(await f.value('select count(*)value from public.'+t))===0,'no '+t+' writes');
 console.log(JSON.stringify({status:'passed',checks,hosted:false,stock_changed:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
