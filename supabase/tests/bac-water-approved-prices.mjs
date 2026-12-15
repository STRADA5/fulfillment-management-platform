import assert from 'node:assert/strict';import{PGlite}from'@electric-sql/pglite';import{pgcrypto}from'@electric-sql/pglite/contrib/pgcrypto';
import{seedCompanyPriceEditor,editorId as id}from'./helpers/company-price-editor-fixture.mjs';import{buildBacPrices}from'../../scripts/build-bac-water-approved-prices.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 const f=await seedCompanyPriceEditor(db),sources=[],old=[];
 for(const [i,seller,slug]of[[0,f.supplier,'strada-fulfillment'],[1,f.client,'strada-vitality']]){
  await db.query('update public.tenants set slug=$2 where id=$1',[seller,slug]);
  const retail=Array.from({length:143},(_,n)=>({source_code:'SYN'+n,name:'Fictional supply '+n,specification:'10 mg',prices:f.prices}));retail[141]={...retail[141],source_code:'BA3',specification:'3g 10 vials'};retail[142]={...retail[142],source_code:'BA10',specification:'10 mL per vial; 10 vials'};
  const wholesale=Array.from({length:124},(_,n)=>({source_code:'WS'+n,name:'Fictional supply '+n,specification:'10 mg',tier_2:f.low,tier_3:f.prices}));wholesale[101]={...wholesale[101],source_code:'BAC',specification:'3 mL'};
  const book=id(8100+i),version=i===0?2:1,costs=i===0?retail.map(()=>({actual_cost_ten_cents:1000})):[];
  await db.query("insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)values($1,$2,$3,$4,$5,$6,repeat('f',64),'Fictional predecessor',$7)",[book,seller,version,JSON.stringify(retail),JSON.stringify(wholesale),JSON.stringify(costs),f.manager]);
  await db.query('update app_private.fulfillment_selling_price_sellers set owner_tenant_id=$1,book_id=$2,version=2 where seller_tenant_id=$1',[seller,book]);
  sources.push({slug,book_version:version,binding_version:2,wholesale_count:124,...(await db.query('select md5(retail_rows::text)retail_md5,md5(wholesale_rows::text)wholesale_md5,md5(cost_references::text)cost_md5 from app_private.fulfillment_selling_price_books where id=$1',[book])).rows[0]});old.push({seller,book,retail,wholesale,costs});
 }
 const history=await f.value("select md5(string_agg(to_jsonb(t)::text,''order by id))value from app_private.fulfillment_selling_price_books t"),access=await f.value("select jsonb_agg(to_jsonb(t)order by id)value from public.fulfillment_client_members t");
 const changed=structuredClone(sources);changed[1].wholesale_md5='0'.repeat(32);await assert.rejects(()=>db.exec(buildBacPrices(changed)),e=>e.message==='bac_price_predecessor_changed');checks++;await db.exec('rollback');
 check(await f.value("select md5(string_agg(to_jsonb(t)::text,''order by id))value from app_private.fulfillment_selling_price_books t")===history,'failure in second workspace rolls first back');
 const sql=buildBacPrices(sources);await db.exec(sql);
 for(const prior of old){
  const current=(await db.query('select b.* from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books b on b.id=s.book_id where s.seller_tenant_id=$1',[prior.seller])).rows[0];
  check(current.wholesale_rows.length===126,'two missing volume entries added once');
  for(const [index,single]of[[101,400],[124,1000],[125,3200]])assert.deepEqual(current.wholesale_rows[index].tier_2,{single,six:single*6,ten:single*10,twelve:single*11});checks+=3;
  assert.deepEqual(current.wholesale_rows[101].tier_3,prior.wholesale[101].tier_3);checks++;
  assert.deepEqual(current.wholesale_rows.slice(0,101),prior.wholesale.slice(0,101));checks++;
  assert.deepEqual(current.wholesale_rows.slice(102,124),prior.wholesale.slice(102));checks++;
  assert.deepEqual(current.retail_rows.map(r=>r.prices),prior.retail.map(r=>r.prices));checks++;
  assert.deepEqual(current.cost_references,prior.costs);checks++;
  assert.deepEqual(await f.value('select wholesale_rows value from app_private.fulfillment_selling_price_books where id=$1',[prior.book]),prior.wholesale);checks++;
 }
 const count=await f.value('select count(*)value from app_private.fulfillment_selling_price_books');await db.exec(sql);check(await f.value('select count(*)value from app_private.fulfillment_selling_price_books')===count,'approved revision replays without duplicate');
 assert.deepEqual(await f.value("select jsonb_agg(to_jsonb(t)order by id)value from public.fulfillment_client_members t"),access);checks++;
 for(const table of['batches','orders','payment_transactions','fulfillment_stock_ledger'])check(Number(await f.value('select count(*)value from public.'+table))===0,'no '+table+' writes');
 console.log(JSON.stringify({status:'passed',checks,hosted:false,stock_changed:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,message:e.message,code:e.code,where:e.where}));process.exitCode=1;}finally{await db.close();}
