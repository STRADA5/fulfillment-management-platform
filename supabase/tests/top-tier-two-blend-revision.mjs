import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {seedCompanyPriceEditor} from './helpers/company-price-editor-fixture.mjs';
const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const sql=readFileSync('supabase/approved-top-tier-two-blend-revision.sql','utf8');
const request=JSON.parse(readFileSync('tmp/top-tier-blend-approved-request.json','utf8'));
try {
 const f=await seedCompanyPriceEditor(db);
 await db.query("update public.tenants set name='Strada Vitality',slug='strada-vitality' where id=$1",[f.client]);
 await db.query("update public.tenants set name='Strada Fulfillment',slug='strada-fulfillment' where id=$1",[f.supplier]);
 await db.exec(readFileSync('supabase/proposed-vitality-top-tier-sheet.sql','utf8'));
 const lockSql=readFileSync('supabase/proposed-top-tier-pos-checkout.sql','utf8').match(/create function app_private\.lock_named_price_sheet_revision\(\)[\s\S]*?create trigger serialize_named_price_sheet_revision[^;]+;/)[0];
 await db.exec(lockSql);
 const before=await f.value("select rows value from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and version=1",[f.client]);
 assert.equal(await f.value("select md5(rows::text) value from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and version=1",[f.client]),request.expected_rows_md5);checks++;
 await assert.rejects(()=>db.exec(sql),e=>e.message==='blend_revision_ti16_cost_changed');checks++;
 await db.query("insert into app_private.fulfillment_company_cost_profiles(seller_tenant_id,profile_key,wholesale_index,cost_cents,rules,version,updated_by)values($1,'wholesale:115',115,26900,'{}',1,$2)",[f.supplier,f.manager]);
 await assert.rejects(()=>db.exec(sql),e=>e.message==='blend_revision_ret60_cost_changed');checks++;
 const rows=Array.from({length:115},(_,i)=>({source_code:'SYN'+i,name:'Fictional inventory',specification:'10 mg',prices:f.prices}));rows[114].source_code='RET60';
 const costs=rows.map((_,i)=>({actual_cost_ten_cents:i===114?15500:1000}));
 const newBook=f.supplier.slice(0,-1)+'9';
 await db.query("insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by) values($1,$2,2,$3,$4,$5,repeat('a',64),'Fictional cost proof',$6)",[newBook,f.supplier,JSON.stringify(rows),JSON.stringify(f.wholesale),JSON.stringify(costs),f.manager]);
 await db.query('update app_private.fulfillment_selling_price_sellers set book_id=$1,version=version+1 where seller_tenant_id=$2',[newBook,f.supplier]);
 const snapshot=()=>f.value("select jsonb_build_object('books',(select jsonb_agg(to_jsonb(x)order by id)from app_private.fulfillment_selling_price_books x),'costs',(select jsonb_agg(to_jsonb(x)order by profile_key)from app_private.fulfillment_company_cost_profiles x),'assignments',(select jsonb_agg(to_jsonb(x)order by client_tenant_id)from app_private.fulfillment_client_selling_prices x),'members',(select jsonb_agg(to_jsonb(x)order by id)from public.fulfillment_client_members x),'stock',(select count(*)from public.fulfillment_stock_ledger),'orders',(select count(*)from public.orders)) value");
 const otherBefore=await snapshot();
 await assert.rejects(()=>db.exec(sql.replace(request.expected_rows_md5,'0'.repeat(32))),e=>e.message==='blend_revision_predecessor_changed');checks++;
 await db.exec(sql);
 const after=await f.value("select rows value from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and version=2",[f.client]);
 assert.equal(after.length,before.length);checks++;
 let changed=0;
 for(let i=0;i<before.length;i++) {
  const change=request.changes.find(c=>c.source_code===before[i].source_code&&c.specification===before[i].specification);
  if(change){assert.deepEqual(after[i],{...before[i],prices:change.prices});changed++;checks++;}
  else assert.deepEqual(after[i],before[i]);
 }
 assert.equal(changed,2);checks++;
 for(const code of ['TI10','TI13','TI30']){assert.deepEqual(after.find(r=>r.source_code===code),before.find(r=>r.source_code===code));checks++;}
 assert.deepEqual(await f.value("select rows value from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and version=1",[f.client]),before);checks++;
 assert.deepEqual(await snapshot(),otherBefore);checks++;
 await db.exec(sql);assert.equal(await f.value('select count(*)::int value from app_private.fulfillment_named_price_sheets'),2);checks++;
 await assert.rejects(()=>db.exec(sql.replace('actual purchase cost times two','different approval')),e=>e.message==='blend_revision_latest_changed');checks++;
 await assert.rejects(()=>db.exec('update app_private.fulfillment_named_price_sheets set version=3 where version=1'),e=>e.message==='fulfillment_immutable_record');checks++;
 await f.actor(f.clientOwner);
 const sheet=await f.value('select public.read_vitality_top_tier_sheet($1) value',[f.client]);assert.equal(sheet.version,2);checks++;
 for(const c of request.changes){assert.deepEqual(sheet.rows.find(r=>r.source_code===c.source_code).prices,c.prices);checks++;}
 console.log(JSON.stringify({status:'passed',checks,changed_rows:2,other_custom_blends_unchanged:true,hosted:false,real_stock_changed:false}));
} catch(e) {console.error(JSON.stringify({status:'failed',checks,message:e.message,code:e.code,stack:e.stack}));process.exitCode=1;} finally {await db.close();}
