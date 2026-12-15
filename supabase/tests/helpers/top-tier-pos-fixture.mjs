import{readFileSync}from'node:fs';import{seedApprovedSellingFixture}from'./approved-selling-fixture.mjs';
export async function prepareTopTierPosFixture(db,options){
 const f=await seedApprovedSellingFixture(db,options);await f.root();
 for(const file of ['proposed-resale-material-options.sql','proposed-pos-order-shipping.sql','proposed-pos-order-shipping-routines.sql'])await db.exec(readFileSync('supabase/'+file,'utf8'));
 // Rehearse against exact current production definitions, including later stock guards.
 for(const name of ['app_private-approved_selling_variant_price','app_private-assert_approved_pos_header','public-pos_quote_approved','public-pos_quote_with_shipping','public-read_approved_pos_prices','app_private-assert_approved_pos_lines','public-read_approved_pos_quote_receipt'])await db.exec(JSON.parse(readFileSync(`tmp/top-tier-current-${name}.json`,'utf8')).definition);
 await db.exec(readFileSync('supabase/proposed-vitality-top-tier-sheet.sql','utf8').split('do $import$')[0]+'commit;');
 await db.exec('create table app_private.fulfillment_provider_price_sources(provider_id uuid primary key references public.fulfillment_provider_accounts(id),source_tenant_id uuid not null references public.tenants(id),approval_reference text not null,created_at timestamptz not null default now())');
 const qsql=readFileSync('supabase/proposed-quote-top-tier.sql','utf8');await db.exec(qsql.slice(qsql.indexOf('create function app_private.company_quote_top_tier_source'),qsql.indexOf('create or replace function public.create_fulfillment_client_quote')));
 const prices={single:1900,six:9900,ten:16000,twelve:17500},rows=[{source_code:'SYN',name:'Synthetic product',specification:'Synthetic only',prices}],ref={owner_tenant_id:f.tenant,plan_key:'top-tier',version:1,source_sha256:'e'.repeat(64)};
 await db.query("insert into app_private.fulfillment_named_price_sheets(owner_tenant_id,plan_key,version,currency,rows,source_sha256,approval_reference)values($1,'top-tier',1,'USD',$2,repeat('e',64),'Fictional Top Tier approval')",[f.tenant,JSON.stringify(rows)]);

 await db.exec(readFileSync('supabase/proposed-top-tier-pos-checkout.sql','utf8'));return {...f,namedReference:ref,namedRows:rows};
}
