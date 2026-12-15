import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {seedWarehousePackingFixture} from './helpers/warehouse-packing-fixture.mjs';
import {id} from './helpers/pos-processor-fixture.mjs';
const db=new PGlite({extensions:{pgcrypto}});let checks=0,sequence=96000;
const value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value,root=()=>db.exec('reset role');
const actor=async user=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:'authenticated'})]);};
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;},denied=async(fn,code)=>{await assert.rejects(fn,e=>e.code===code);checks++;};
try{
 const f=await seedWarehousePackingFixture(db);await root();for(const file of ['proposed-opening-inventory-review.sql','proposed-inventory-categories.sql','proposed-item-tax-quotes.sql','proposed-tax-profiles.sql'])await db.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 await actor(f.owner);const read=()=>value('select public.read_fulfillment_tax_setup($1) value',[f.tenant]);eq((await read()).profile.enabled,false);
 const input={engine:'manual',enabled:true,manual_rate_millionths:75000,manual_regions:['NV'],shipping_taxable:false,stripe_provider_id:null};
 const key=id(sequence++),save=(data=input,version=0,request=key)=>value('select public.save_fulfillment_tax_profile($1,$2,$3,$4) value',[f.tenant,JSON.stringify(data),version,request]);
 const saved=await save();eq(saved.manual_rate_millionths,75000);eq(saved.version,1);eq(await save(),saved);
 await denied(()=>save({...input,manual_rate_millionths:70000}),'23505');await denied(()=>save(input,0,id(sequence++)),'40001');
 await denied(()=>save({...input,manual_regions:['ZZ']},1,id(sequence++)),'22023');await denied(()=>save({...input,manual_regions:['NV','NV']},1,id(sequence++)),'22023');
 await denied(()=>save({...input,stripe_provider_id:f.foreign,engine:'stripe_tax'},1,id(sequence++)),'42501');
 await denied(()=>save({...input,stripe_provider_id:f.square,engine:'stripe_tax'},1,id(sequence++)),'42501');
 const automatic=await save({...input,engine:'stripe_tax',stripe_provider_id:f.stripe},1,id(sequence++));eq(automatic.engine,'stripe_tax');eq(automatic.stripe_environment,'test');eq(automatic.manual_rate_millionths,75000);
 await actor(f.outsider);await denied(read,'42501');await denied(save,'42501');await actor(f.owner);
 const codeRequest=id(sequence++),taxCode=()=>value("select public.save_fulfillment_product_tax_code($1,$2,'txcd_99999999','Fictional physical goods',0,$3) value",[f.tenant,f.product,codeRequest]);
 const code=await taxCode();eq(code.version,1);eq(await taxCode(),code);await denied(()=>value("select public.save_fulfillment_product_tax_code($1,$2,'txcd_00000000','Changed',0,$3) value",[f.tenant,f.product,codeRequest]),'23505');
 eq((await value('select public.read_fulfillment_product_tax_code($1,$2) value',[f.tenant,f.product])).tax_code,'txcd_99999999');
 await root();eq(await value("select has_table_privilege('authenticated','app_private.fulfillment_tax_profile_events','SELECT,INSERT,UPDATE,DELETE') value"),false);
 await denied(()=>db.query('delete from app_private.fulfillment_tax_profile_events where tenant_id=$1',[f.tenant]),'42501');
 eq(await value('select sales_tax_enabled value from public.tenants where id=$1',[f.tenant]),true); // Existing fictional POS setting is untouched.
 console.log(`Tax profiles: ${checks} PostgreSQL checks passed. Manual/automatic selection, separate merchants, unchanged existing settings, original retries and private history verified locally.`);
}catch(error){console.error(JSON.stringify({message:error.message,code:error.code,where:error.where,position:error.position,stack:error.code?.length===5?undefined:error.stack,query:error.query?.slice(-500)},null,2));process.exitCode=1;}finally{await db.close();}
