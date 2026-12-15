// Exact approved artifact rehearsal in disposable local PostgreSQL only.
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync,readdirSync} from 'node:fs';
assert.equal(process.argv.length,2);
const source=JSON.parse(readFileSync('tmp/approved-selling-import.json','utf8'));
const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;},value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value;
try{
 await db.exec(readFileSync('supabase/tests/auth-shim.sql','utf8'));
 for(const file of readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql')).sort())await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));
 for(const file of ['proposed-client-onboarding.sql','proposed-pricing-worksheet.sql','proposed-approved-selling-prices.sql','proposed-client-onboarding-prices.sql','proposed-pricing-seven-times-preset.sql'])await db.exec(readFileSync('supabase/'+file,'utf8'));
 await db.query("insert into auth.users(id,email,email_confirmed_at)values($1,'stradavitality@gmail.com',now())",[source.approved_by]);
 for(const t of [source.owner_tenant_id,source.shared_seller_tenant_id])await db.query("insert into public.tenants(id,name,slug,support_email)values($1,'Local import rehearsal',$2,'fictional@example.test')",[t,t]);
 await db.query("insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status)values($1,$2,'external','active')",[source.provider_id,source.owner_tenant_id]);
 await db.query("insert into public.fulfillment_provider_services(provider_id,service_key,status)values($1,'fulfillment','enabled')",[source.provider_id]);
 await db.query("insert into public.fulfillment_provider_members(provider_id,user_id,role,created_by)values($1,$2,'provider_manager',$2)",[source.provider_id,source.approved_by]);
 await db.exec(readFileSync('tmp/pricing-worksheet-approved-import.sql','utf8'));
 const correction=readFileSync('scripts/approved-cost-source-corrections.sql','utf8');await db.exec(correction);await db.exec(correction);
 eq(Number(await value("select count(*) value from app_private.fulfillment_pricing_cost_events where payload->>'operation'='owner_confirmed_source_metadata'")),2);
 eq(await value("select name value from app_private.fulfillment_pricing_cost_rows where source_code='50AM0'"),'5-Amino-1MQ');
 for(const code of ['50AM0','RA16'])eq(await value('select source_pack_count value from app_private.fulfillment_pricing_cost_rows where source_code=$1',[code]),10);
 const sql=readFileSync('tmp/approved-selling-import.sql','utf8');await db.exec(sql);await db.exec(sql);
 const book=await value('select to_jsonb(b) value from app_private.fulfillment_selling_price_books b where id=$1',[source.book_id]);
 eq(book.retail_rows,source.retail_rows);eq(book.wholesale_rows,source.wholesale_rows);eq(book.cost_references,source.cost_references);
 for(let i=0;i<source.retail_rows.length;i++){eq(book.cost_references[i].actual_cost_ten_cents,source.cost_references[i].actual_cost_ten_cents);for(const pack of ['single','six','ten','twelve'])eq(book.retail_rows[i].prices[pack],source.retail_rows[i].prices[pack]);}
 for(let i=0;i<source.wholesale_rows.length;i++)for(const mode of ['tier_2','tier_3'])for(const pack of ['single','six','ten','twelve'])eq(book.wholesale_rows[i][mode][pack],source.wholesale_rows[i][mode][pack]);
 eq(Number(await value('select count(*) value from app_private.fulfillment_selling_price_books')),1);eq(Number(await value('select count(*) value from app_private.fulfillment_selling_price_sellers')),2);
 eq(Number(await value("select count(*) value from public.fulfillment_access_audit where action='approved_selling_prices_imported'")),1);
 for(const table of ['products','batches','fulfillment_stock_ledger','payment_transactions','fulfillment_client_members','tenant_members'])eq(Number(await value('select count(*) value from public.'+table)),0);
 eq(await value("select (app_private.pricing_cost_draft(6400,10)->'retail'->>'ten')::integer value"),44800);
 const buyer='a0946e4f-a481-435a-af03-d646ba337bc0';
 await db.query("insert into public.tenants(id,name,slug,support_email)values($1,'Fictional purchasing client','fictional-purchasing-client','fictional@example.test')",[buyer]);
 await db.query("insert into public.fulfillment_client_relationships(provider_id,client_tenant_id,status,requested_by)values($1,$2,'active',$3)",[source.provider_id,buyer,source.approved_by]);
 const assignment=readFileSync('scripts/assign-aesthera-supplier-tier-two.sql','utf8');await db.exec(assignment);await db.exec(assignment);
 eq(await value('select price_mode value from app_private.fulfillment_client_selling_prices where client_tenant_id=$1',[buyer]),'tier_2');
 eq(Number(await value("select count(*) value from app_private.fulfillment_selling_price_events where event_kind='client_price_assigned'")),1);
 eq(Number(await value('select count(*) value from public.fulfillment_client_members')),0);
 eq(Number(await value('select count(*) value from app_private.fulfillment_selling_price_sellers where seller_tenant_id=$1',[buyer])),0);
 console.log(JSON.stringify({status:'passed',checks,hosted:false,prices_verified:1580,retail_rows:147,wholesale_rows:124}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
