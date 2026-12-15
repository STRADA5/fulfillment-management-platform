import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {seedWarehousePackingFixture} from './helpers/warehouse-packing-fixture.mjs';
import {id} from './helpers/pos-processor-fixture.mjs';
const db=new PGlite({extensions:{pgcrypto}});let checks=0,sequence=81000;
const crlfCompatible=process.argv.length===3&&process.argv[2]==='--crlf-compatible';
assert.ok(process.argv.length===2||crlfCompatible,'Only the local CRLF compatibility rehearsal may be selected.');
const root=()=>db.exec('reset role'),value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value;
const actor=async user=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:'authenticated'})]);};
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;},denied=async(fn,code)=>{await assert.rejects(fn,e=>e.code===code);checks++;};
try{
 const f=await seedWarehousePackingFixture(db);await root();
 if(crlfCompatible){
  const current=await value("select pg_get_functiondef('public.pos_quote_v3(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid)'::regprocedure) value");
  await db.exec(current.replace(/\r?\n/g,'\r\n'));
  eq((await value("select pg_get_functiondef('public.pos_quote_v3(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid)'::regprocedure) value")).includes('\r\n'),true);
 }
 for(const file of ['proposed-opening-inventory-review.sql','proposed-inventory-categories.sql',crlfCompatible?'proposed-item-tax-quotes-compatible.sql':'proposed-item-tax-quotes.sql'])await db.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 const stockBefore=await value('select sum(quantity_available)::integer value from public.batches');
 const membersBefore=await value('select count(*)::integer value from public.fulfillment_client_members');
 await actor(f.owner);
 const read=()=>value('select public.read_fulfillment_item_settings($1,$2) value',[f.tenant,f.product]);
 eq((await read()).version,0);eq((await read()).tax_treatment,'review');
 const key=id(sequence++);
 const save=(category='medical-supplies',version=0,request=key,previous=null,tax='taxable',reference=null)=>value('select public.save_fulfillment_item_settings($1,$2,$3,$4,$5,$6,$7,$8) value',[f.tenant,f.product,category,tax,reference,version,previous,request]);
 const saved=await save();eq(saved.category,'medical-supplies');eq(saved.tax_treatment,'taxable');eq(saved.version,1);eq(await save(),saved);
 await denied(()=>save('cosmetics'),'23505');await denied(()=>save('cosmetics',0,id(sequence++)),'40001');
 await denied(()=>save('cosmetics',1,id(sequence++),null),'40001');
 await denied(()=>save('cosmetics',1,id(sequence++),saved.category_id,'exempt',null),'22023');
 await denied(()=>save('cosmetics',1,id(sequence++),saved.category_id,'taxable','Not an exemption'),'22023');
 const exempt=await save('cosmetics',1,id(sequence++),saved.category_id,'exempt','Synthetic exemption reference');eq(exempt.tax_treatment,'exempt');eq((await read()).exemption_reference,'Synthetic exemption reference');
 await actor(f.outsider);await denied(read,'42501');await denied(()=>save(),'42501');await actor(f.owner);
 const all=await value("select public.read_fulfillment_operations_v3($1,'inventory','all',1,'all') value",[f.tenant]);
 const cosmetics=await value("select public.read_fulfillment_operations_v3($1,'inventory','all',1,'cosmetics') value",[f.tenant]);
 eq(cosmetics.totals.inventory,all.inventory.filter(i=>i.name==='Synthetic product').length);eq(cosmetics.category,'cosmetics');
 const empty=await value("select public.read_fulfillment_operations_v3($1,'inventory','all',1,'vitamins-supplements') value",[f.tenant]);eq(empty.inventory,[]);eq(empty.totals.inventory,0);
 await denied(()=>value("select public.read_fulfillment_operations_v3($1,'orders','all',1,'cosmetics') value",[f.tenant]),'22023');
 const data={name:'Synthetic category draft',slug:'synthetic-category-draft',family_code:'CATTEST',classification:'other_regulated',category:'medical-supplies',requires_age_gate:false,packs:[{units_per_pack:1,price_cents:1000}]};
 const draftRequest=id(sequence++),draft=await value('select public.create_fulfillment_product_draft($1,$2,$3) value',[f.tenant,JSON.stringify(data),draftRequest]);
 eq(draft.item_settings.category,'medical-supplies');eq(draft.item_settings.tax_treatment,'taxable');
 eq((await value('select public.create_fulfillment_product_draft($1,$2,$3) value',[f.tenant,JSON.stringify(data),draftRequest])).product_id,draft.product_id);
 await denied(()=>value('select public.create_fulfillment_product_draft($1,$2,$3) value',[f.tenant,JSON.stringify({...data,category:'cosmetics'}),draftRequest]),'23505');
 const grouped=await value("select public.read_fulfillment_product_setup_v2($1,1,'medical-supplies') value",[f.tenant]);eq(grouped.total,1);eq(grouped.products[0].item_settings.category,'medical-supplies');
 const lines=[{row_number:1,warehouse:'Georgia',product:'Synthetic medical item',strength:'',container:'each',packaging:'Singles',reported_quantity:15,lot_text:'',expiry_text:'',notes:''}];
 const imported=await value("select public.import_fulfillment_opening_counts($1,'synthetic-categories','Synthetic only',repeat('a',64),$2,$3) value",[f.tenant,JSON.stringify(lines),id(sequence++)]);
 const importId=imported.selected_id,catKey=id(sequence++);
 const opening=(category='medical-supplies',version=0,key=catKey)=>value('select public.set_fulfillment_opening_category($1,$2,1,$3,$4,$5) value',[f.tenant,importId,category,version,key]);
 const tagged=await opening();eq(tagged.category_version,1);eq(await opening(),tagged);await denied(()=>opening('cosmetics'),'23505');await denied(()=>opening('cosmetics',0,id(sequence++)),'40001');
 const review=await value('select public.read_fulfillment_opening_counts_v2($1,$2) value',[f.tenant,importId]);eq(review.lines[0].category,'medical-supplies');eq(review.lines[0].quantity,15);eq(review.lines[0].version,0);
 await actor(f.outsider);await denied(()=>opening(),'42501');await actor(f.owner);await denied(()=>value('select public.set_fulfillment_opening_category($1,$2,99,$3,0,$4) value',[f.tenant,importId,'peptides',id(sequence++)]),'42501');
 await root();eq(await value('select lines value from app_private.fulfillment_opening_counts where id=$1',[importId]),lines);
 eq(await value('select count(*)::integer value from app_private.fulfillment_opening_count_adjustments'),0);
 eq(await value('select sum(quantity_available)::integer value from public.batches'),stockBefore);eq(await value('select count(*)::integer value from public.fulfillment_client_members'),membersBefore);
 eq(await value('select classification value from public.products where id=$1',[draft.product_id]),'other_regulated');
 eq(await value("select has_table_privilege('authenticated','app_private.fulfillment_item_settings_events','SELECT,INSERT,UPDATE,DELETE') value"),false);
 eq(await value("select has_function_privilege('service_role','public.save_fulfillment_item_settings(uuid,uuid,text,text,text,integer,uuid,uuid)','EXECUTE') value"),false);
 await denied(()=>db.query('delete from app_private.fulfillment_item_settings_events where product_id=$1',[f.product]),'42501');
 await db.query("update public.product_categories set status='archived' where id=$1",[saved.category_id]);await actor(f.owner);await denied(()=>save('medical-supplies',2,id(sequence++),exempt.category_id),'23514');

 await root();
 const taxLines=[{product_id:f.product,line_total_cents:10000},{product_id:draft.product_id,line_total_cents:10000}];
 const taxQuote=()=>value("select app_private.calculate_inventory_item_tax($1,'NV',$2,1001) value",[f.tenant,JSON.stringify(taxLines)]);
 const tax=await taxQuote();eq(tax.taxable_amount_cents,9500);eq(tax.tax_cents,950);eq(tax.total_cents,19949);eq(tax.policy_snapshot.length,2);
 await denied(()=>value("select app_private.calculate_inventory_item_tax($1,'NV',$2,0) value",[f.tenant,JSON.stringify([{product_id:f.product,line_total_cents:10,tax_treatment:'exempt'}])]),'22023');
 await denied(()=>value("select app_private.calculate_inventory_item_tax($1,'FL',$2,0) value",[f.tenant,JSON.stringify(taxLines)]),'23514');
 await denied(()=>value("select app_private.calculate_inventory_item_tax($1,'NV',$2,20001) value",[f.tenant,JSON.stringify(taxLines)]),'22023');
 await db.query('update public.tenants set sales_tax_enabled=false where id=$1',[f.tenant]);await denied(taxQuote,'23514');await db.query('update public.tenants set sales_tax_enabled=true where id=$1',[f.tenant]);
 await denied(()=>value("select app_private.calculate_inventory_item_tax($1,'NV',$2,0) value",[f.tenant,JSON.stringify([{product_id:id(999999),line_total_cents:10}])]),'42501');
 eq(await value("select has_function_privilege('authenticated','app_private.calculate_inventory_item_tax(uuid,text,jsonb,integer)','EXECUTE') value"),false);


 await actor(f.owner);
 const posInput=[f.tenant,f.register,f.location,JSON.stringify([{variant_id:f.variant,batch_id:f.batch,quantity:1}]),JSON.stringify({name:'Synthetic tax buyer'}),id(sequence++)];
 const posQuote=await value("select public.pos_quote_v4($1,$2,$3,'local_handover','US','NV',$4,0,$5,null,$6) value",posInput);
 eq(posQuote.subtotal_cents,1000);eq(posQuote.tax_cents,0);eq(posQuote.total_cents,1000);
 eq((await value("select public.pos_quote_v4($1,$2,$3,'local_handover','US','NV',$4,0,$5,null,$6) value",posInput)).quote_id,posQuote.quote_id);
 await denied(f.quote,'23514');
 await root();
 eq((await value('select calculation value from app_private.fulfillment_pos_item_tax_snapshots where quote_id=$1',[posQuote.quote_id])).tax_cents,0);
 eq(await value("select has_table_privilege('authenticated','app_private.fulfillment_pos_item_tax_snapshots','SELECT,INSERT,UPDATE,DELETE') value"),false);
 await denied(()=>db.query('delete from app_private.fulfillment_pos_item_tax_snapshots where quote_id=$1',[posQuote.quote_id]),'42501');


 await root();await db.query('delete from public.tenant_members where tenant_id=$1 and user_id=$2',[f.tenant,f.owner]);await actor(f.owner);
 eq((await read()).product_id,f.product);
 const independentData={...data,name:'Standalone owner draft',slug:'standalone-owner-draft',family_code:'STANDCAT',category:'vitamins-supplements'};
 const independent=await value('select public.create_fulfillment_product_draft($1,$2,$3) value',[f.tenant,JSON.stringify(independentData),id(sequence++)]);eq(independent.item_settings.category,'vitamins-supplements');eq(independent.item_settings.tax_treatment,'review');
 await root();eq(Number(await value('select count(*) value from public.tenant_members where tenant_id=$1 and user_id=$2',[f.tenant,f.owner])),0);
 await db.query("update public.fulfillment_client_members set status='disabled' where client_tenant_id=$1 and user_id=$2",[f.tenant,f.owner]);await actor(f.owner);await denied(read,'42501');


 await root();const badQuote=id(sequence++),badRequest=id(sequence++);
 await db.query("insert into public.pos_quotes select (jsonb_populate_record(null::public.pos_quotes,to_jsonb(q)||jsonb_build_object('id',$2::uuid,'request_id',$3::uuid))).* from public.pos_quotes q where q.id=$1",[posQuote.quote_id,badQuote,badRequest]);
 const frozenTax=await value('select calculation value from app_private.fulfillment_pos_item_tax_snapshots where quote_id=$1',[posQuote.quote_id]);
 await denied(()=>db.query('insert into app_private.fulfillment_pos_item_tax_snapshots(quote_id,client_tenant_id,calculation)values($1,$2,$3)',[badQuote,f.tenant,JSON.stringify({...frozenTax,total_cents:999})]),'23514');
 await denied(()=>db.query('insert into app_private.fulfillment_pos_item_tax_snapshots(quote_id,client_tenant_id,calculation)values($1,$2,$3)',[badQuote,f.otherTenant,JSON.stringify(frozenTax)]),'23503');


 await root();await db.query("insert into public.profiles(id,display_name)values($1,'Synthetic platform admin')on conflict(id)do nothing",[f.outsider]);
 await db.query("insert into public.platform_members(user_id,role)values($1,'admin')",[f.outsider]);
 eq(await value('select app_private.is_fulfillment_platform_admin($1) value',[f.outsider]),false);
 await db.query("insert into app_private.installation_administrators(user_id,status,role,approval_reference)values($1,'active','admin','Synthetic only')",[f.outsider]);
 eq(await value('select app_private.is_fulfillment_platform_admin($1) value',[f.outsider]),true);
 await actor(f.outsider);await denied(read,'42501');

 console.log(`Inventory categories: ${checks} PostgreSQL checks passed. Grouping, tax-review defaults, immutable source counts, original retries and company access are verified locally.`);
}catch(error){console.error(JSON.stringify({message:error.message,code:error.code,where:error.where,query:error.query?.slice(-600),position:error.position,stack:error.code?.length===5?undefined:error.stack},null,2));process.exitCode=1;}finally{await db.close();}
