// Disposable in-process PostgreSQL only; no supplied URL, key or hosted target.
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync,readdirSync} from 'node:fs';
assert.equal(process.argv.length,2);
const db=new PGlite({extensions:{pgcrypto}});
const id=n=>`fac90000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [owner,manager,sales,outsider,provider,recipient,rowId,staff]=[1,2,3,4,5,6,7,8].map(id);
let checks=0;
const check=(v,msg)=>{assert.ok(v,msg);checks++;};
const actor=async who=>{await db.exec('reset role;set role authenticated');await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:who,role:'authenticated'})]);};
const root=()=>db.exec('reset role');
const value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value;
const denied=async(fn,code)=>{await assert.rejects(fn,e=>e.code===code);checks++;};
const read=()=>value('select public.read_fulfillment_pricing_worksheet($1) value',[owner]);
const edit={source_code:'SYNTHETIC',name:'Fictional supply',specification:'Fictional ten units',source_pack_count:10,actual_cost_cents:12345};
const save=(request=id(30),version=1,patch=edit,row=rowId)=>value('select public.save_fulfillment_pricing_cost($1,$2,$3,$4,$5) value',[owner,row,version,JSON.stringify(patch),request]);
try{
 await db.exec(readFileSync(new URL('./auth-shim.sql',import.meta.url),'utf8'));
 for(const name of readdirSync(new URL('../migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())await db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 await db.exec(readFileSync(new URL('../proposed-pricing-worksheet.sql',import.meta.url),'utf8'));
 for(const who of [manager,sales,outsider,staff])await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[who,who+'@example.test']);
 await db.query("insert into public.tenants(id,name,slug,support_email) values($1,'Fictional supplier','pricing-supplier','desk@example.test'),($2,'Fictional seller','pricing-recipient','seller@example.test')",[owner,recipient]);
 await db.query("insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status) values($1,$2,'external','active')",[provider,owner]);
 await db.query("insert into public.fulfillment_provider_services(provider_id,service_key,status) values($1,'fulfillment','enabled')",[provider]);
 await db.query("insert into public.fulfillment_provider_members(provider_id,user_id,role,created_by) values($1,$2,'provider_manager',$2),($1,$3,'warehouse_staff',$2)",[provider,manager,staff]);
 await db.query('insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by) values($1,$2)',[recipient,manager]);
 await db.query("insert into public.fulfillment_client_members(client_tenant_id,user_id,role,created_by) values($1,$2,'salesperson',$3)",[recipient,sales,manager]);
 const prices={single:900,six:5000,ten:8000,twelve:9000};
 const approved=[{source_code:'SYNTHETIC',name:'Fictional supply',specification:'Fictional ten units',tier_2:prices,tier_3:prices,review_notes:[]}];
 await db.query('insert into app_private.fulfillment_pricing_workbooks(owner_tenant_id,approved_wholesale,approved_source_sha256,cost_source_sha256,approval_reference,approved_by) values($1,$2,$3,$3,$4,$5)',[owner,JSON.stringify(approved),'a'.repeat(64),'Fictional owner approval',manager]);
 await db.query('insert into app_private.fulfillment_pricing_sheet_shares(owner_tenant_id,reader_tenant_id,approval_reference) values($1,$2,$3)',[owner,recipient,'Fictional share approval']);
 await db.query('insert into app_private.fulfillment_pricing_cost_rows(id,owner_tenant_id,source_code,name,specification,source_pack_count,actual_cost_cents) values($1,$2,$3,$4,$5,10,12000)',[rowId,owner,edit.source_code,edit.name,edit.specification]);
 for(const table of ['fulfillment_pricing_workbooks','fulfillment_pricing_sheet_shares','fulfillment_pricing_cost_rows','fulfillment_pricing_cost_events'])
  check(!(await value("select has_table_privilege('authenticated',$1,'SELECT,INSERT,UPDATE,DELETE') value",['app_private.'+table])),'private '+table);
 await actor(manager);const before=await read();check(before.can_edit_costs&&before.cost_rows.length===1,'manager reads costs');
 await actor(sales);const shared=await read();check(!shared.can_edit_costs&&shared.cost_rows.length===0&&shared.approved_wholesale.length===1,'sales sees approved tiers without supplier costs');
 await denied(()=>save(),'42501');
 for(const who of [outsider,staff]){await actor(who);await denied(()=>read(),'42501');}
 await actor(manager);
 for(const patch of [{...edit,prices_published:true},{...edit,actual_cost_cents:0},{...edit,actual_cost_cents:'100'},{...edit,source_pack_count:'10'},{...edit,name:' invalid'}])await denied(()=>save(id(90),1,patch),'22023');
 const saved=await save();check(saved.status==='cost_saved_prices_are_drafts'&&!saved.prices_published&&!saved.inventory_changed&&!saved.payments_changed,'save is draft only');
 check(saved.row.version===2&&saved.row.actual_cost_cents===12345&&saved.row.draft_prices.retail.ten===74070,'cost changes calculate six-times retail');
 const replay=await save();check(replay.replayed&&replay.row.version===2,'same request does not edit twice');
 await denied(()=>save(id(30),1,{...edit,actual_cost_cents:13000}),'23505');
 await denied(()=>save(id(31),1),'40001');
 const after=await read();check(JSON.stringify(after.approved_wholesale)===JSON.stringify(before.approved_wholesale),'approved wholesale not overwritten');
 const newRow=await save(id(32),0,{...edit,source_code:'NEW-SYNTHETIC',source_pack_count:50},id(33));
 check(newRow.row.draft_prices===null,'50-pack never becomes a ten-pack');
 const recovered=await value('select public.read_fulfillment_pricing_cost_receipt($1,$2) value',[owner,id(30)]);check(recovered.row.version===2,'committed lost reply has original receipt');
 check(await value('select public.read_fulfillment_pricing_cost_receipt($1,$2) value',[owner,id(999)])===null,'missing receipt is not success');
 await root();
 check(Number(await value('select count(*) as value from app_private.fulfillment_pricing_cost_events'))===2,'one immutable event per actual save');
 await denied(()=>db.exec("update app_private.fulfillment_pricing_workbooks set approval_reference='replace'"),'42501');
 await denied(()=>db.exec('delete from app_private.fulfillment_pricing_cost_events'),'42501');
 for(const table of ['orders','batches','payment_providers','payment_transactions','fulfillment_stock_ledger'])check(Number(await value('select count(*) as value from public.'+table))===0,'no business transactions in '+table);
 await db.query("update public.fulfillment_provider_members set status='disabled' where provider_id=$1 and user_id=$2",[provider,manager]);
 await actor(manager);await denied(()=>save(),'42501');await denied(()=>read(),'42501');
 await root();await db.query("update public.fulfillment_provider_accounts set status='suspended' where id=$1",[provider]);
 await actor(sales);await denied(()=>read(),'42501');
 console.log(JSON.stringify({status:'passed',checks,hosted:false}));
}catch(error){console.error(JSON.stringify({status:'failed',checks,code:error.code,message:error.message,where:error.where}));process.exitCode=1;}
finally{await db.close();}
