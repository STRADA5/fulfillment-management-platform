import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {prepareSharedPosFixture} from './helpers/shared-pos-fixture.mjs';
import {buildInventoryPriceCompletion,completedTopTierRows} from '../../scripts/build-inventory-price-completion.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const equal=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 const f=await prepareSharedPosFixture(db,{internalCost:true}),id=f.id;
 await db.exec('reset role');
 await db.query("insert into public.fulfillment_client_members(client_tenant_id,user_id,role,created_by)values($1,$2,'client_owner',$2)",[f.client,f.manager]);
 // Fictional counterpart of the saved cost profile and two sale-pack policies.
 const pharma=[{source_code:'GTT1200P30',name:'Fictional pharma 1200',specification:'Fictional 1200 presentation',prices:{single:13200,six:79200,ten:132000,twelve:145200}},{source_code:'GTT2000P',name:'Fictional pharma 2000',specification:'Fictional 2000 presentation',prices:{single:9600,six:57600,ten:96000,twelve:105600}}];
 for(const seller of[f.supplier,f.client]){
  const b=(await db.query('select b.*from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books b on b.id=s.book_id where s.seller_tenant_id=$1',[seller])).rows[0];
  const retail=[...b.retail_rows,...pharma],wholesale=structuredClone(b.wholesale_rows);
  if(seller===f.supplier){while(wholesale.length<42)wholesale.push(null);wholesale.push({source_code:'GTT600',name:'Fictional glutathione',specification:'600 mg',tier_2:{single:1925,six:11550,ten:19250,twelve:21175},tier_3:{single:1556,six:5552,ten:10563,twelve:11511}});}
  wholesale.push(...pharma.map(r=>({source_code:r.source_code,name:r.name,specification:r.specification,tier_2:r.prices,tier_3:r.prices})));
  const next=seller===f.supplier?id(26001):id(26002);
  await db.query("insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)values($1,$2,2,$3,$4,$5,repeat('f',64),'Fictional completion predecessor',$6)",[next,seller,JSON.stringify(retail),JSON.stringify(wholesale),JSON.stringify(b.cost_references),f.manager]);
  await db.query('update app_private.fulfillment_selling_price_variants set book_id=$1 where seller_tenant_id=$2',[next,seller]);
  await db.query('update app_private.fulfillment_selling_price_sellers set book_id=$1 where seller_tenant_id=$2',[next,seller]);
 }
 await db.query("insert into app_private.fulfillment_company_cost_profiles(seller_tenant_id,profile_key,retail_index,wholesale_index,cost_cents,rules,version,updated_by)values($1,'-:42',null,42,3500,'{\"retail\":null,\"materials\":null,\"tier_2\":{},\"tier_3\":{}}',2,$2)",[f.supplier,f.manager]);
 const old=(await db.query('select r.*from app_private.buyer_company_price_heads h join app_private.buyer_company_price_routes r on r.id=h.route_id where h.owner_tenant_id=$1',[f.supplier])).rows[0],route=id(26003);
 await db.query("insert into app_private.buyer_company_price_routes(id,owner_tenant_id,version,client_tenant_id,source_location_id,ordering_email,account_name,approved_by,approval_reference,cost_manifest,category_tax_rates,cost_source_snapshot)values($1,$2,2,$3,$4,'buyer@example.invalid','Fictional reseller',$5,'Fictional cost source',$6,'{\"peptides\":0}',app_private.company_buyer_cost_source($2,false))",[route,f.supplier,f.client,f.location,f.manager,JSON.stringify([{product_id:f.product,purchase_basis:{purchase_units:10,purchase_cost_cents:3500}}])]);
 await db.query('insert into app_private.buyer_pack_price_anchors(id,owner_tenant_id,variant_id,route_id,snapshot)select gen_random_uuid(),owner_tenant_id,variant_id,$1,snapshot from app_private.buyer_pack_price_anchors where route_id=$2',[route,old.id]);
 await db.query('update app_private.buyer_company_price_heads set route_id=$1 where owner_tenant_id=$2',[route,f.supplier]);
 const named=(await db.query("select *,md5(rows::text)rows_md5 from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and plan_key='top-tier'order by version desc limit 1",[f.client])).rows[0];
 const guards=(await db.query('select s.seller_tenant_id,s.owner_tenant_id,s.book_id,s.version binding_version,b.version book_version,md5(b.retail_rows::text)retail_md5,md5(b.wholesale_rows::text)wholesale_md5,md5(b.cost_references::text)cost_md5 from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books b on b.id=s.book_id')).rows;
 const routeGuard=(await db.query('select r.id,r.version,md5(r.cost_manifest::text)manifest_md5,md5(r.cost_source_snapshot::text)cost_md5,(select count(*)from app_private.buyer_pack_price_anchors a where a.route_id=r.id)::integer anchors from app_private.buyer_company_price_routes r where id=$1',[route])).rows[0];
 const c={actor:f.manager,provider:f.provider,supplier:f.supplier,client:f.client,named,guards,routeGuard,cost:{product_id:f.product,profile_key:'-:42',version:2,previous_cost_cents:3500,cost_ten_cents:6200,purchase_basis:{purchase_units:1,purchase_cost_cents:620}},single_only:['GTT1200P30','GTT2000P'],changes:Array.from({length:32},(_,i)=>({source_code:'FICTIONAL-PRICE-'+i,name:'Fictional price '+i,specification:'Fictional presentation '+i,prices:{single:1000+i,six:(1000+i)*6,ten:(1000+i)*10,twelve:(1000+i)*11}}))};
 const stable=await f.value("select jsonb_build_object('orders',(select count(*)from public.orders),'ledger',(select count(*)from public.fulfillment_stock_ledger),'payments',(select count(*)from public.payment_transactions),'members',(select count(*)from public.fulfillment_client_members))value");
 const beforeBooks=(await db.query('select s.seller_tenant_id,b.retail_rows,b.wholesale_rows from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books b on b.id=s.book_id')).rows;
 await assert.rejects(()=>db.exec(buildInventoryPriceCompletion({...c,named:{...c.named,rows_md5:'0'.repeat(32)}})));checks++;
 await db.exec('rollback');
 const sql=buildInventoryPriceCompletion(c);await db.exec(sql);
 equal(await f.value("select jsonb_build_object('orders',(select count(*)from public.orders),'ledger',(select count(*)from public.fulfillment_stock_ledger),'payments',(select count(*)from public.payment_transactions),'members',(select count(*)from public.fulfillment_client_members))value"),stable);
 equal(await f.value('select cost_cents value from app_private.fulfillment_company_cost_profiles where seller_tenant_id=$1 and profile_key=$2',[f.supplier,'-:42']),6200);
 equal(await f.value('select version value from app_private.fulfillment_company_cost_profiles where seller_tenant_id=$1 and profile_key=$2',[f.supplier,'-:42']),3);
 equal(await f.value("select rows value from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and plan_key='top-tier'and version=$2",[f.client,named.version]),named.rows);
 equal(await f.value("select rows value from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and plan_key='top-tier'order by version desc limit 1",[f.client]),completedTopTierRows(c));
 const after=(await db.query('select s.seller_tenant_id,b.retail_rows,b.wholesale_rows from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books b on b.id=s.book_id')).rows;
 for(const a of after){const b=beforeBooks.find(x=>x.seller_tenant_id===a.seller_tenant_id);for(const section of ['retail_rows','wholesale_rows'])for(let i=0;i<a[section].length;i++){
  const r=a[section][i],prior=b[section][i];if(!r||!c.single_only.includes(r.source_code)){equal(r,prior);continue;}
  equal(r.sale_pack_sizes,[1]);for(const key of section==='retail_rows'?['prices']:['tier_2','tier_3']){equal(r[key].single,prior[key].single);equal([r[key].six,r[key].ten,r[key].twelve],[null,null,null]);}
 }}
 const active=(await db.query('select r.*from app_private.buyer_company_price_heads h join app_private.buyer_company_price_routes r on r.id=h.route_id where h.owner_tenant_id=$1',[f.supplier])).rows[0];
 equal(active.version,3);equal(active.cost_manifest[0].purchase_basis,c.cost.purchase_basis);
 equal(active.cost_source_snapshot,await f.value('select app_private.company_buyer_cost_source($1,false)value',[f.supplier]));
 equal(Number(await f.value('select count(*)value from app_private.buyer_pack_price_anchors where route_id=$1',[active.id])),routeGuard.anchors);
 const revisions=await f.value('select count(*)::integer value from app_private.fulfillment_selling_price_events');await db.exec(sql);
 equal(await f.value('select count(*)::integer value from app_private.fulfillment_selling_price_events'),revisions);
 writeFileSync('tmp/inventory-price-completion-db-proof.json',JSON.stringify({status:'passed',checks,synthetic_only:true},null,2));console.log(JSON.stringify({status:'passed',checks,synthetic_only:true}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,message:e.message,code:e.code,where:e.where}));process.exitCode=1;}finally{await db.close();}
