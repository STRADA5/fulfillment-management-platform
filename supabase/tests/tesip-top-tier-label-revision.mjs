import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{PGlite}from'@electric-sql/pglite';import{pgcrypto}from'@electric-sql/pglite/contrib/pgcrypto';import{seedCompanyPriceEditor}from'./helpers/company-price-editor-fixture.mjs';
const db=new PGlite({extensions:{pgcrypto}}),sql=readFileSync('supabase/approved-tesip-top-tier-label-revision.sql','utf8'),[source]=JSON.parse(readFileSync('tmp/tesip-named-top-tier-current.json','utf8')),request=JSON.parse(readFileSync('tmp/tesip-top-tier-approved-request.json','utf8'));let checks=0;const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 const f=await seedCompanyPriceEditor(db);await db.query("update public.tenants set slug='strada-vitality',name='Strada Vitality'where id=$1",[f.client]);await db.exec(readFileSync('supabase/proposed-vitality-top-tier-sheet.sql','utf8'));await db.query("insert into app_private.fulfillment_named_price_sheets(owner_tenant_id,plan_key,version,currency,rows,source_sha256,approval_reference)values($1,'top-tier',2,'USD',$2,$3,$4)",[f.client,JSON.stringify(source.rows),source.source_sha256,source.approval_reference]);
 const original=await f.value("select rows value from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and version=2",[f.client]);check((await f.value("select md5(rows::text)value from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and version=2",[f.client]))===request.expected_rows_md5,'verified predecessor');
 const books=await f.value("select jsonb_agg(to_jsonb(t)order by id)value from app_private.fulfillment_selling_price_books t");
 await assert.rejects(()=>db.exec(sql.replace(request.expected_rows_md5,'0'.repeat(32))),e=>e.message==='tesip_label_predecessor_changed');checks++;
 await db.exec(sql);const revised=await f.value("select rows value from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and version=3",[f.client]);let changed=0;
 for(let i=0;i<original.length;i++){const c=request.changes.find(c=>c.source_code===original[i].source_code);if(c){assert.deepEqual(revised[i],{...original[i],name:c.name});changed++;checks++;}else assert.deepEqual(revised[i],original[i]);}
 check(changed===4,'only four approved names change');assert.deepEqual(revised.map(r=>r.prices),original.map(r=>r.prices));checks++;
 assert.deepEqual(await f.value("select rows value from app_private.fulfillment_named_price_sheets where owner_tenant_id=$1 and version=2",[f.client]),original);checks++;
 assert.deepEqual(await f.value("select jsonb_agg(to_jsonb(t)order by id)value from app_private.fulfillment_selling_price_books t"),books);checks++;
 await db.exec(sql);check(Number(await f.value('select count(*)value from app_private.fulfillment_named_price_sheets'))===3,'original request replays without duplicate revision');
 await assert.rejects(()=>db.exec(sql.replace('Owner-approved TESIP display names','Different approval')),e=>e.message==='tesip_label_latest_changed');checks++;
 for(const t of['orders','payment_transactions','batches','fulfillment_stock_ledger'])check(Number(await f.value('select count(*)value from public.'+t))===0,'no '+t+' writes');
 await assert.rejects(()=>db.exec('update app_private.fulfillment_named_price_sheets set version=4 where version=2'),e=>e.message==='fulfillment_immutable_record');checks++;
 console.log(JSON.stringify({status:'passed',checks,changed_names:4,prices_changed:false,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
