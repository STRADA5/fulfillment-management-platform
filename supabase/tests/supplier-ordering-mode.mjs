import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {seedCompanyPriceEditor} from './helpers/company-price-editor-fixture.mjs';
import {buildSupplierOrderingMode} from '../../scripts/build-supplier-ordering-mode.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const check=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 const f=await seedCompanyPriceEditor(db),config={owner:f.supplier,actor:f.manager,book:f.book,bindingVersion:1,bookVersion:1,reference:'Fictional supplier ordering uses its existing approved source book; buyer plans separately reviewed.'};
 const snapshot=async()=>f.value("select jsonb_build_array((select md5(jsonb_agg(to_jsonb(b) order by id)::text) from app_private.fulfillment_selling_price_books b),(select count(*) from public.bulk_buyer_accounts),(select count(*) from public.tenant_members),(select count(*) from public.fulfillment_stock_balances))value");
 const old=await snapshot(),sql=buildSupplierOrderingMode(config);
 await db.exec(sql);check(await f.value('select mode value from app_private.organization_pricing_settings where tenant_id=$1',[f.supplier]),'organization_tier');check(await snapshot(),old);
 await db.exec(sql);check(Number(await f.value("select count(*)value from app_private.fulfillment_selling_price_events where event_kind='supplier_ordering_mode_initialized'")),1);
 await assert.rejects(()=>db.exec(buildSupplierOrderingMode({...config,bindingVersion:2})),/supplier_ordering_mode_price_source_changed/);checks++;await db.exec('rollback');
 await db.query("update public.fulfillment_provider_members set status='disabled' where user_id=$1 and provider_id=$2",[f.manager,f.provider]);await assert.rejects(()=>db.exec(sql),/supplier_ordering_mode_authority_changed/);checks++;await db.exec('rollback');
 await db.query("update public.fulfillment_provider_members set status='active' where user_id=$1 and provider_id=$2",[f.manager,f.provider]);await db.query("update app_private.organization_pricing_settings set approval_reference='Another deliberate approval' where tenant_id=$1",[f.supplier]);await assert.rejects(()=>db.exec(sql),/supplier_ordering_mode_existing_configuration_changed/);checks++;await db.exec('rollback');check(await snapshot(),old);
 console.log(JSON.stringify({status:'passed',checks,hosted:false,stock_changed:false,access_grants:0}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message}));process.exitCode=1;}finally{await db.close();}
