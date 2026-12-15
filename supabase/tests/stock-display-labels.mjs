// Isolated real-schema PostgreSQL only. No hosted URL or credentials accepted.
import assert from'node:assert/strict';import{readFileSync}from'node:fs';
import{PGlite}from'@electric-sql/pglite';import{pgcrypto}from'@electric-sql/pglite/contrib/pgcrypto';
import{seedCompanyPriceEditor,editorId as id}from'./helpers/company-price-editor-fixture.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const check=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 const f=await seedCompanyPriceEditor(db);
 await db.exec(JSON.parse(readFileSync('tmp/stock-display-reader-predecessor.json','utf8')).definition);
 await db.query("insert into public.fulfillment_location_addresses(id,name,line1,city,region,postal_code)values($1,'Fictional warehouse','1 Example Lane','Reno','NV','89501')",[id(201)]);
 await db.query("insert into public.fulfillment_locations(id,provider_id,kind,code,name,timezone,address_id,created_by)values($1,$2,'warehouse','SYN','Fictional warehouse','America/Chicago',$3,$4)",[id(202),f.provider,id(201),f.manager]);
 await db.query("insert into public.products(id,tenant_id,name,slug,classification)values($1,$2,'Fictional stock product','fictional-stock','cosmetic')",[id(203),f.supplier]);
 await db.query("insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by)values($1,$2,'FICTIONAL-STOCK',$3)",[id(203),f.supplier,f.manager]);
 for(const [n,size,status,quantity]of[[204,10,'available',2],[205,null,'quarantined',3]]){
  const sku='FICTIONAL-'+n;
  await db.query("insert into public.product_variants(id,tenant_id,product_id,sku,name)values($1,$2,$3,$4,'Fictional presentation')",[id(n),f.supplier,id(203),sku]);
  if(size)await db.query('insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by)values($1,$2,$3,$4,$5)',[id(n),id(203),size,sku,f.manager]);
  await db.query("insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available,expires_at)values($1,$2,$3,$4,$5,$6,$7,$7,'2028-01-01')",[id(n+10),f.supplier,id(203),id(n),sku+'-LOT',status,quantity]);
  await db.query("select app_private.apply_fulfillment_stock_delta($1,$2,$3,$4,$5,'opening_balance','batch',$4,$6,$7)",[f.supplier,f.provider,id(202),id(n+10),quantity,id(n+20),f.manager]);
 }
 const stable=()=>f.value("select jsonb_build_object('stock',(select jsonb_agg(to_jsonb(x)order by id)from public.fulfillment_stock_balances x),'orders',(select count(*)from public.orders),'members',(select jsonb_agg(to_jsonb(x)order by id)from public.fulfillment_provider_members x))value");
 const before=await stable();
 await f.actor(f.manager);const original=await f.value('select public.read_fulfillment_stock_workspace($1,null)value',[f.provider]);check(original.balances.length,2);check(original.balances[0].product_name,undefined);
 await db.exec('reset role');await db.exec(readFileSync('supabase/proposed-stock-display-labels.sql','utf8'));check(await stable(),before);
 await f.actor(f.manager);const enriched=await f.value('select public.read_fulfillment_stock_workspace($1,null)value',[f.provider]);check(enriched.balances.length,2);
 for(let i=0;i<2;i++){const old=original.balances[i],next=enriched.balances[i];check(Object.fromEntries(Object.keys(old).map(k=>[k,next[k]])),old);check(next.product_name,'Fictional stock product');check(next.stock_owner_name,'synthetic-supplier');check(next.sku,'FICTIONAL-'+(204+i));check(next.units_per_pack,i===0?10:null);check(next.batch_status,i===0?'available':'quarantined');}
 await f.actor(f.outsider);await assert.rejects(()=>f.value('select public.read_fulfillment_stock_workspace($1,null)value',[f.provider]),e=>e.code==='42501');checks++;
 await f.actor(f.clientOwner);check((await f.value('select public.read_fulfillment_stock_workspace(null,$1)value',[f.client])).balances.length,0);
 await f.actor(f.manager);await assert.rejects(()=>f.value('select public.read_fulfillment_stock_workspace($1,$2)value',[f.provider,f.client]),e=>e.code==='22023');checks++;
 await db.exec('reset role');await db.query("update public.fulfillment_provider_members set status='disabled'where user_id=$1",[f.manager]);await f.actor(f.manager);await assert.rejects(()=>f.value('select public.read_fulfillment_stock_workspace($1,null)value',[f.provider]),e=>e.code==='42501');checks++;
 await db.exec('reset role');await db.query("update public.fulfillment_provider_members set status='active'where user_id=$1",[f.manager]);check(await stable(),before);
 console.log(JSON.stringify({status:'passed',checks,hosted:false,stock_changes:0,access_grants:0}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
