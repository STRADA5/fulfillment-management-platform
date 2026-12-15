// Exercise the exact administrative rename against the standalone schema locally only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {seedApprovedSellingFixture} from './helpers/approved-selling-fixture.mjs';
assert.equal(process.argv.length,2);
const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 const f=await seedApprovedSellingFixture(db);await f.root();
 const before=JSON.parse(readFileSync('tmp/wolverine-name-preflight.json','utf8'));
 const revision=JSON.parse(readFileSync('tmp/wolverine-name-revision.json','utf8'));
 const book=before.book,owner=book.owner_tenant_id,manager=book.approved_by;
 const supplier='cd42ef79-f3c3-4c26-9433-d4b4718efa31';
 await db.query("insert into auth.users(id,email,email_confirmed_at)values($1,'stradavitality@gmail.com',now())",[manager]);
 for(const tenant of [...new Set([...before.sellers.map(s=>s.seller_tenant_id),owner])])await db.query("insert into public.tenants(id,name,slug,support_email)values($1::uuid,'Fictional company',$1::text,'fictional@example.test')",[tenant]);
 await db.query("insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status)values($1,$2,'external','active')",[supplier,owner]);
 await db.query("insert into public.fulfillment_provider_services(provider_id,service_key,status)values($1,'fulfillment','enabled')",[supplier]);
 await db.query("insert into public.fulfillment_provider_members(provider_id,user_id,role,created_by)values($1,$2,'provider_manager',$2)",[supplier,manager]);
 await db.query('insert into app_private.fulfillment_selling_price_books select * from jsonb_populate_record(null::app_private.fulfillment_selling_price_books,$1)',[JSON.stringify(book)]);
 for(const s of before.sellers.filter(s=>s.book_id===book.id))await db.query('insert into app_private.fulfillment_selling_price_sellers select * from jsonb_populate_record(null::app_private.fulfillment_selling_price_sellers,$1)',[JSON.stringify(s)]);
 for(const a of before.assignments)await db.query('insert into app_private.fulfillment_client_selling_prices select * from jsonb_populate_record(null::app_private.fulfillment_client_selling_prices,$1)',[JSON.stringify(a)]);
 await db.query("insert into app_private.fulfillment_pricing_workbooks(owner_tenant_id,approved_wholesale,approved_source_sha256,cost_source_sha256,approval_reference,approved_by)values($1,'[]',repeat('a',64),repeat('b',64),'Fictional source',$2)",[owner,manager]);
 for(const c of before.worksheet_rows)await db.query('insert into app_private.fulfillment_pricing_cost_rows select * from jsonb_populate_record(null::app_private.fulfillment_pricing_cost_rows,$1)',[JSON.stringify(c)]);
 const tables=['orders','batches','fulfillment_stock_ledger','payment_transactions','fulfillment_client_members','fulfillment_provider_members','tenant_members'];
 const counts=Object.fromEntries(await Promise.all(tables.map(async t=>[t,Number(await f.value('select count(*) value from public.'+t))])));
 const sql=readFileSync('tmp/wolverine-name-revision.sql','utf8');await db.exec(sql);await db.exec(sql);
 const newer=await f.value('select to_jsonb(b) value from app_private.fulfillment_selling_price_books b where id=$1',[revision.new_book_id]);
 eq(newer.retail_rows,revision.retail_rows);eq(newer.wholesale_rows,revision.wholesale_rows);eq(newer.cost_references,book.cost_references);
 eq(await f.value('select to_jsonb(b) value from app_private.fulfillment_selling_price_books b where id=$1',[book.id]),book);
 for(const key of ['retail_rows','wholesale_rows'])for(let i=0;i<book[key].length;i++){
  const old=book[key][i],row=newer[key][i];eq({...row,name:old.name},old);
  eq(row.name,revision.names[old.source_code]??old.name);
 }
 for(const c of before.worksheet_rows){const row=await f.value('select to_jsonb(c) value from app_private.fulfillment_pricing_cost_rows c where id=$1',[c.id]);eq({...row,name:c.name,version:c.version,updated_at:c.updated_at},c);eq(row.name,revision.names[c.source_code]);eq(row.version,c.version+1);}
 const sellers=(await db.query('select * from app_private.fulfillment_selling_price_sellers where owner_tenant_id=$1',[owner])).rows;
 eq(sellers.length,2);for(const s of sellers){eq(s.book_id,revision.new_book_id);eq(s.version,2);}
 const a=await f.value('select to_jsonb(a) value from app_private.fulfillment_client_selling_prices a where provider_id=$1',[supplier]);
 eq(a.price_mode,'tier_2');eq(a.book_id,revision.new_book_id);eq(a.version,2);
 eq(Number(await f.value("select count(*) value from app_private.fulfillment_selling_price_events where event_kind='selling_names_revised'")),1);
 eq(Number(await f.value("select count(*) value from app_private.fulfillment_pricing_cost_events where payload->>'operation'='owner_confirmed_display_name'")),2);
 for(const t of tables)eq(Number(await f.value('select count(*) value from public.'+t)),counts[t]);
 console.log(JSON.stringify({status:'passed',checks,hosted:false,renamed_products:2,prices_unchanged:true,old_book_immutable:true,idempotent:true}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
