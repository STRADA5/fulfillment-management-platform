// Disposable local database only. This file accepts no hosted connection.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {prepareTopTierPosFixture} from './helpers/top-tier-pos-fixture.mjs';
import {id} from './helpers/pos-processor-fixture.mjs';
import {buildCompanyBuyerPricing} from '../../scripts/build-company-buyer-pricing.mjs';
import {buildStockedRetailGapRevision,retailPackageCents} from '../../scripts/build-stocked-retail-gap-revision.mjs';
import {buildTopTierExactIdentityAlias} from '../../scripts/build-top-tier-exact-identity-alias.mjs';
assert.equal(process.argv.length,2);
const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const check=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 const f=await prepareTopTierPosFixture(db);await f.root();
 await db.exec(readFileSync('supabase/proposed-company-price-editor.sql','utf8'));
 const changed=['valid_buyer_account_setup_input','buyer_account_setup_context','create_reviewed_buyer_account_core','register_fulfillment_buyer_setup_intent','manage_bulk_buyer','registered_pack_tier_price','read_bulk_buyer_portal','submit_bulk_buyer_order'];
 for(const p of JSON.parse(readFileSync('tmp/internal-buyer-predecessor-functions.json','utf8')).filter(p=>changed.includes(p.proname)))await db.exec(p.definition+';');
 await db.exec(JSON.parse(readFileSync('tmp/internal-buyer-current-commerce-guard.json','utf8')).definition+';');
 const invoice=readFileSync('supabase/proposed-accepted-quote-invoices.sql','utf8');await db.exec(invoice.slice(invoice.indexOf('create function app_private.valid_quote_invoice_tax_rates'),invoice.indexOf('create sequence app_private.fulfillment_quote_invoice_number_sequence')));
 await db.exec(buildCompanyBuyerPricing());
 const provider=id(99101),address=id(99102),location=id(99103),route=id(99104),product=id(99105),variant=id(99106),client=f.otherTenant;
 await db.query("insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status)values($1,$2,'external','active')",[provider,f.tenant]);
 await db.query("insert into public.fulfillment_provider_services(provider_id,service_key,status)values($1,'fulfillment','enabled')",[provider]);
 await db.query("insert into public.fulfillment_provider_members(provider_id,user_id,role,created_by)values($1,$2,'provider_manager',$2)",[provider,f.owner]);
 await db.query("insert into public.fulfillment_location_addresses(id,name,line1,city,region,postal_code)values($1,'Fictional','1 Example St','Reno','NV','89501')",[address]);
 await db.query("insert into public.fulfillment_locations(id,provider_id,kind,code,name,timezone,address_id,created_by)values($1,$2,'warehouse','SYN-RG','Fictional','America/Chicago',$3,$4)",[location,provider,address,f.owner]);
 await db.query('insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by)values($1,$2)',[client,f.owner]);
 await db.query("insert into public.fulfillment_client_members(client_tenant_id,user_id,role,created_by)values($1,$2,'client_owner',$2)",[client,f.owner]);
 await db.query("insert into public.products(id,tenant_id,name,slug,classification,status)values($1,$2,'Fictional missing Retail','fictional-retail-missing','supplement','active')",[product,f.tenant]);
 await db.query("insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents,status)values($1,$2,$3,'SYN-RG','Default',100,'active')",[variant,f.tenant,product]);
 const wholesale={source_code:'SYN-RG',name:'Fictional missing Retail',specification:'100000 IU; ampule',tier_2:{single:1600,six:9600,ten:16000,twelve:17600},tier_3:{single:null,six:null,ten:null,twelve:null}};
 const original=(await db.query('select * from app_private.fulfillment_selling_price_books where id=$1',[f.book])).rows[0];
 const bases=[{product_id:f.product,source_code:'SYN',specification:'Synthetic only',purchase_basis:{purchase_units:10,purchase_cost_cents:1000},source_keys:['fictional:existing'],sizes:[1,6,10,12]},
 {product_id:product,source_code:wholesale.source_code,specification:wholesale.specification,purchase_basis:{purchase_units:6,purchase_cost_cents:1400},source_keys:['fictional:new'],sizes:[1,6,10,12,100]}];
 const manifest=bases.map(({sizes,...b})=>b),costs=await f.value('select app_private.company_buyer_cost_source($1,false)value',[f.tenant]);
 await db.query("insert into app_private.buyer_company_price_routes(id,owner_tenant_id,version,client_tenant_id,source_location_id,ordering_email,account_name,approved_by,approval_reference,category_tax_rates,cost_source_snapshot,cost_manifest)values($1,$2,1,$3,$4,'fictional@example.test','Fictional affiliate',$5,'Fictional setup','{}',$6,$7)",[route,f.tenant,client,location,f.owner,JSON.stringify(costs),JSON.stringify(manifest)]);
 await db.query('insert into app_private.buyer_company_price_heads(owner_tenant_id,route_id)values($1,$2)',[f.tenant,route]);
 const configs=[];
 for(const [i,seller]of[f.tenant,client].entries()){
  const book=id(99200+i),oldRetail=structuredClone(original.retail_rows);oldRetail[0].prices.single=i?11500:6860;
  const w=[...original.wholesale_rows,wholesale];
  await db.query("insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)values($1,$2,2,$3,$4,$5,repeat('b',64),'Fictional gap predecessor',$6)",[book,seller,JSON.stringify(oldRetail),JSON.stringify(w),JSON.stringify(original.cost_references),f.owner]);
  if(i===0){await db.query('update app_private.fulfillment_selling_price_sellers set book_id=$1 where seller_tenant_id=$2',[book,seller]);await db.query('update app_private.fulfillment_selling_price_variants set book_id=$1,retail_index=null where variant_id=$2',[book,f.variant]);await db.query("insert into app_private.fulfillment_selling_price_variants(variant_id,seller_tenant_id,book_id,wholesale_index,pack_count,approval_reference)values($1,$2,$3,1,1,'Fictional missing Retail')",[variant,seller,book]);}
  else await db.query("insert into app_private.fulfillment_selling_price_sellers(seller_tenant_id,owner_tenant_id,book_id,status,approval_reference)values($1,$1,$2,'active','Fictional affiliate')",[seller,book]);
  const source=(await db.query("select s.version binding_version,b.version book_version,md5(b.retail_rows::text)retail_md5,md5(b.wholesale_rows::text)wholesale_md5,md5(b.cost_references::text)cost_md5 from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books b on b.id=s.book_id where s.seller_tenant_id=$1",[seller])).rows[0];
  const added={source_code:wholesale.source_code,name:wholesale.name,specification:wholesale.specification,prices:Object.fromEntries(Object.entries({single:1,six:6,ten:10,twelve:12,hundred:100}).map(([k,n])=>[k,retailPackageCents(bases[1].purchase_basis,n)])),review_notes:[]};
  configs.push({...source,seller_tenant_id:seller,book_id:book,retail_count:1,wholesale_count:2,share_count:1,new_rows:[added],mappings:[{source_code:'SYN',specification:'Synthetic only',wholesale_index:0,expected_wholesale:w[0],target_retail_index:0,expected_retail:oldRetail[0],kind:'existing_approved_retail'},
  {source_code:wholesale.source_code,specification:wholesale.specification,wholesale_index:1,expected_wholesale:wholesale,target_retail_index:1,expected_retail:added,kind:'company_retail_formula'}],links:i?[]:[{variant_id:f.variant,product_id:f.product,retail_index:null,wholesale_index:0,pack_count:6,version:1,source_code:'SYN',specification:'Synthetic only'},
  {variant_id:variant,product_id:product,retail_index:null,wholesale_index:1,pack_count:1,version:1,source_code:wholesale.source_code,specification:wholesale.specification}]});
 }
 await db.query("insert into app_private.fulfillment_client_selling_prices(provider_id,client_tenant_id,book_id,price_mode,updated_by)values($1,$2,$3,'tier_2',$4)",[provider,client,configs[0].book_id,f.owner]);
 for(const s of configs)s.formula={single_multiplier:6,pack_multiplier:6};
 const c={supplier_id:f.tenant,client_id:client,provider_id:provider,actor_id:f.owner,route_id:route,route_version:1,formula:{twelve_billed_units:12},purchase_bases:bases,sources:configs};
 const stable=()=>f.value("select jsonb_build_object('products',(select jsonb_agg(to_jsonb(x)order by id)from public.products x),'variants',(select jsonb_agg(to_jsonb(x)order by id)from public.product_variants x),'stock',(select jsonb_agg(to_jsonb(x)order by id)from public.fulfillment_stock_balances x),'orders',(select count(*)from public.orders),'payments',(select count(*)from public.payment_transactions),'members',(select jsonb_agg(to_jsonb(x)order by id)from public.fulfillment_client_members x),'costs',(select app_private.company_buyer_cost_source('"+f.tenant+"',false)),'named',(select jsonb_agg(to_jsonb(x)order by owner_tenant_id,plan_key,version)from app_private.fulfillment_named_price_sheets x))value");
 const before=await stable();
 const deny=async(patch,message)=>{await assert.rejects(()=>db.exec(buildStockedRetailGapRevision({...c,...patch})),e=>e.message===message);checks++;await db.exec('rollback');check(await stable(),before);check(Number(await f.value("select count(*)value from app_private.fulfillment_selling_price_events where event_kind='owner_approved_stocked_retail_gap_revision'")),0);};
 await deny({actor_id:f.outsider},'retail_gap_supplier_authority_changed');
 await deny({route_version:2},'retail_gap_cost_source_changed');
 const wrong=structuredClone(configs);wrong[1].binding_version++;await deny({sources:wrong},'retail_gap_predecessor_changed'); // both companies roll back
 const wrongLink=structuredClone(configs);wrongLink[0].links[0].version++;await deny({sources:wrongLink},'retail_gap_pack_links_changed');
 const wrongCost=structuredClone(bases);wrongCost[0].purchase_basis.purchase_cost_cents++;await deny({purchase_bases:wrongCost},'retail_gap_cost_basis_changed');
 await db.exec(buildStockedRetailGapRevision(c));check(await stable(),before);
 for(const s of configs){
  const current=(await db.query('select b.* from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books b on b.id=s.book_id where s.seller_tenant_id=$1',[s.seller_tenant_id])).rows[0];
  check(current.retail_rows,[s.mappings[0].expected_retail,...s.new_rows]);check(current.wholesale_rows,[original.wholesale_rows[0],wholesale]);check(current.cost_references,original.cost_references);
  check(current.retail_rows[1].prices,{single:1400,six:8400,ten:14000,twelve:16800,hundred:140000});
  check((await db.query('select retail_rows from app_private.fulfillment_selling_price_books where id=$1',[s.book_id])).rows[0].retail_rows,[s.mappings[0].expected_retail]);
 }
 check((await db.query('select retail_index from app_private.fulfillment_selling_price_variants where variant_id=$1',[variant])).rows[0].retail_index,1);
 check(await f.value("select price_mode value from app_private.fulfillment_client_selling_prices where provider_id=$1",[provider]),'tier_2');
 check(await f.value("select a.book_id=s.book_id value from app_private.fulfillment_client_selling_prices a join app_private.fulfillment_selling_price_sellers s on s.seller_tenant_id=$1 where a.provider_id=$2",[f.tenant,provider]),true);
 const revisions=await f.value('select count(*)value from app_private.fulfillment_selling_price_books');await db.exec(buildStockedRetailGapRevision(c));check(await f.value('select count(*)value from app_private.fulfillment_selling_price_books'),revisions);
 check(Number(await f.value("select count(*)value from app_private.fulfillment_selling_price_events where event_kind='owner_approved_stocked_retail_gap_revision'")),2);
 const changedReplay=structuredClone(c);changedReplay.sources[0].mappings[0].expected_retail.prices.single++;await assert.rejects(()=>db.exec(buildStockedRetailGapRevision(changedReplay)),e=>e.message==='retail_gap_replay_changed');checks++;await db.exec('rollback');
 check(retailPackageCents({purchase_units:6,purchase_cost_cents:1},1),1);check(retailPackageCents({purchase_units:7,purchase_cost_cents:1},100),86);
 check(retailPackageCents({purchase_units:6,purchase_cost_cents:1400},1,7),1633);check(retailPackageCents({purchase_units:6,purchase_cost_cents:1400},100,7),163333);
 // The supplier's pre-existing named sheet is used for this fictional alias.
 // Test against the same real source function, not a successful provider stub.
 const sheet=(await db.query("select version,md5(rows::text)rows_md5,rows from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 order by version desc limit 1",[f.tenant])).rows[0];
 const alias={owner:f.tenant,supplier:f.tenant,provider,actor:f.owner,version:sheet.version,rows_md5:sheet.rows_md5,source:sheet.rows[0],target:{source_code:wholesale.source_code,name:wholesale.name,specification:wholesale.specification,prices:sheet.rows[0].prices},identity_approval:'Fictional reviewed exact strength identity; copy approved prices without changing other entries.'};
 await assert.rejects(()=>db.exec(buildTopTierExactIdentityAlias({...alias,actor:f.outsider})),e=>e.message==='top_tier_alias_authority_changed');checks++;await db.exec('rollback');
 await assert.rejects(()=>db.exec(buildTopTierExactIdentityAlias({...alias,rows_md5:'0'.repeat(32)})),e=>e.message==='top_tier_alias_predecessor_changed');checks++;await db.exec('rollback');
 const stableBeforeAlias=await stable();await db.exec(buildTopTierExactIdentityAlias(alias));
 const afterAlias=await stable();check({...afterAlias,named:stableBeforeAlias.named},stableBeforeAlias);
 const revised=(await db.query('select rows from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and version=$2',[f.tenant,sheet.version+1])).rows[0].rows;check(revised,[...sheet.rows,alias.target]);
 await db.exec(buildTopTierExactIdentityAlias(alias));check(Number(await f.value("select count(*)value from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and version=$2",[f.tenant,sheet.version+1])),1);
 console.log(JSON.stringify({status:'passed',checks,hosted:false,production_mutations:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
