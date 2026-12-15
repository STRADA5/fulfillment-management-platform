import {readFileSync} from 'node:fs';import {seedCompanyPriceEditor,editorId as id} from './company-price-editor-fixture.mjs';
export async function prepareClientTopTierFixture(db){
 const f=await seedCompanyPriceEditor(db,{beforeEditor:async d=>{await d.exec(readFileSync('supabase/proposed-client-onboarding.sql','utf8'));await d.exec(readFileSync('supabase/proposed-client-onboarding-prices.sql','utf8'));}});
 await db.exec(readFileSync('supabase/proposed-vitality-top-tier-sheet.sql','utf8').split('do $import$')[0]+'commit;');
 await db.exec(readFileSync('supabase/tests/fixtures/client-top-tier-prior-functions.sql','utf8'));
 await db.query("update public.tenants set slug='strada-fulfillment' where id=$1",[f.supplier]);await db.query("update public.tenants set slug='strada-vitality',name='Strada Vitality' where id=$1",[f.client]);
 const book=id(7800),prices={single:500,six:3000,ten:5000,twelve:5500},named={single:450,six:2400,ten:4000,twelve:4400},source=[{...f.wholesale[0],tier_2:prices}],row={source_code:'SYN',name:'Synthetic supply',specification:'10 mg',prices:named};
 await db.query("insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)values($1,$2,1,$3,$4,'[]',repeat('c',64),'Fictional current Vitality sheet',$5)",[book,f.client,JSON.stringify(f.retail),JSON.stringify(source),f.manager]);
 await db.query('update app_private.fulfillment_selling_price_sellers set owner_tenant_id=$1,book_id=$2 where seller_tenant_id=$1',[f.client,book]);
 await db.query("insert into app_private.fulfillment_named_price_sheets(owner_tenant_id,plan_key,version,currency,rows,source_sha256,approval_reference)values($1,'top-tier',1,'USD',$2,repeat('d',64),'Fictional approved Top Tier')",[f.client,JSON.stringify([row])]);
 return {...f,sourceBook:book,currentTierTwo:prices,topTierPrices:named};
}
