// Exact supplied price data in disposable local PG; no hosted target accepted.
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync} from 'node:fs';
import {seedApprovedSellingFixture} from './helpers/approved-selling-fixture.mjs';
import {id} from './helpers/pos-processor-fixture.mjs';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 const f=await seedApprovedSellingFixture(db),{root,actor,value}=f;await root();
 await db.exec(readFileSync('supabase/proposed-resale-material-options.sql','utf8'));
 const source=JSON.parse(readFileSync('tmp/aesthera-resale-import.json','utf8')),master=JSON.parse(readFileSync('tmp/approved-selling-import.json','utf8'));
 const owner=source.owner_tenant_id,supplier=master.owner_tenant_id,manager=master.approved_by,provider=master.provider_id,user=id(96000);
 for(const [u,email]of [[manager,'stradavitality@gmail.com'],[user,'shane@aestheraglobalsolutions.com']])await db.query('insert into auth.users(id,email,email_confirmed_at)values($1,$2,now())',[u,email]);
 for(const t of [owner,supplier])await db.query("insert into public.tenants(id,name,slug,support_email)values($1,'Fictional company',$2,'fictional@example.test')",[t,t]);
 await db.query("insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status)values($1,$2,'external','active')",[provider,supplier]);
 await db.query("insert into public.fulfillment_provider_services(provider_id,service_key,status)values($1,'fulfillment','enabled')",[provider]);
 await db.query("insert into public.fulfillment_provider_members(provider_id,user_id,role,created_by)values($1,$2,'provider_manager',$2)",[provider,manager]);
 await db.query("insert into public.fulfillment_client_relationships(provider_id,client_tenant_id,status,requested_by)values($1,$2,'active',$3)",[provider,owner,manager]);
 await db.query('insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by)values($1,$2)',[owner,user]);
 await db.query("insert into public.fulfillment_client_members(client_tenant_id,user_id,role,created_by)values($1,$2,'client_owner',$3)",[owner,user,manager]);
 await db.query("insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)values($1,$2,1,$3,$4,$5,$6,'Fictional local source precondition',$7)",[master.book_id,supplier,JSON.stringify(master.retail_rows),JSON.stringify(master.wholesale_rows),JSON.stringify(master.cost_references),master.source_sha256,manager]);
 await db.query("insert into app_private.fulfillment_selling_price_sellers(seller_tenant_id,owner_tenant_id,book_id,status,approval_reference)values($1,$1,$2,'active','Fictional precondition')",[supplier,master.book_id]);
 await db.query("insert into app_private.fulfillment_client_selling_prices(provider_id,client_tenant_id,book_id,price_mode,updated_by)values($1,$2,$3,'tier_2',$4)",[provider,owner,master.book_id,manager]);
 const tables=['products','batches','fulfillment_stock_ledger','orders','payment_transactions','fulfillment_client_members','fulfillment_provider_members','tenant_members'];
 const before=Object.fromEntries(await Promise.all(tables.map(async t=>[t,Number(await value('select count(*) value from public.'+t))])));
 const sql=readFileSync('tmp/aesthera-resale-approved-import.sql','utf8');await db.exec(sql);await db.exec(sql);
 const book=await value('select to_jsonb(b) value from app_private.fulfillment_selling_price_books b where id=$1',[source.book_id]);
 eq(book.retail_rows,source.retail_rows);eq(book.cost_references,source.cost_references);eq(book.wholesale_rows,[]);
 for(let n=0;n<147;n++){
  for(const p of ['single','six','twelve'])eq(book.retail_rows[n].prices[p],source.retail_rows[n].prices[p]);
  for(const p of ['six','twelve'])eq(book.retail_rows[n].material_prices[p],source.retail_rows[n].material_prices[p]);
  for(const p of ['actual_cost_ten_cents','shipping_input_cents','water_input_cents'])eq(book.cost_references[n][p],source.cost_references[n][p]);
  eq(book.retail_rows[n].prices.ten,null);
 }
 for(const table of tables)eq(Number(await value('select count(*) value from public.'+table)),before[table]);
 eq(await value('select owner_tenant_id value from app_private.fulfillment_selling_price_sellers where seller_tenant_id=$1',[owner]),owner);
 eq(await value('select book_id value from app_private.fulfillment_client_selling_prices where client_tenant_id=$1',[owner]),master.book_id);
 eq(await value('select price_mode value from app_private.fulfillment_client_selling_prices where client_tenant_id=$1',[owner]),'tier_2');
 eq(Number(await value("select count(*) value from app_private.fulfillment_selling_price_events where event_kind='resale_source_imported'")),1);
 await actor(user);const response=await value('select public.read_approved_pos_prices($1) value',[owner]);
 const parsed=loadProduction('lib/fulfillment-pos/approved-prices.ts').ApprovedPosPrices.parse(response);eq(parsed.retail_rows.length,147);eq(parsed.wholesale_rows.length,0);
 const purchasing=await value('select public.read_my_supplier_price_sheet($1,$2) value',[provider,owner]);eq(purchasing.price_mode,'tier_2');eq(purchasing.rows[0].prices,master.wholesale_rows[0].tier_2);eq(JSON.stringify(purchasing).includes('material_prices'),false);eq(JSON.stringify(purchasing).includes('actual_cost'),false);
 console.log(JSON.stringify({status:'passed',checks,hosted:false,selling_prices_verified:735,reference_inputs_verified:441}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where,position:e.position}));process.exitCode=1;}finally{await db.close();}
