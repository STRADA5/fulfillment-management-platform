import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist';
import {readFileSync,readdirSync} from 'node:fs';
import {mkdtemp,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {execFile as execFileCallback} from 'node:child_process';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';
import {seedProcessorFixture,id} from './helpers/pos-processor-fixture.mjs';
const native=process.argv.length===3&&process.argv[2]==='--native';assert.ok(process.argv.length===2||native,'No database target is accepted.');
let db,cluster,clusterRoot;const nativeClients=[];
if(native){
 const {default:EmbeddedPostgres}=await import('embedded-postgres');clusterRoot=await mkdtemp(join(tmpdir(),'solseal-tax-'));assert.equal(dirname(clusterRoot),resolve(tmpdir()));
 const port=await new Promise((done,reject)=>{const server=createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const p=server.address().port;server.close(()=>done(p));});});
 cluster=new EmbeddedPostgres({databaseDir:join(clusterRoot,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
 await cluster.initialise();await cluster.start();const main=cluster.getPgClient('postgres','127.0.0.1');await main.connect();nativeClients.push(main);db={query:(...args)=>main.query(...args),exec:sql=>main.query(sql),close:async()=>{}};
}else db=new PGlite({extensions:{pgcrypto,btree_gist}});
let checks=0,sequence=99000;
const value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value,root=()=>db.exec('reset role');
const actor=async user=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:'authenticated'})]);};
const service=async()=>{await db.exec('set role service_role');await db.query("select set_config('request.jwt.claim.role','service_role',false),set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");};
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;},denied=async(fn,code)=>{await assert.rejects(fn,e=>e.code===code);checks++;};
try{
 const baseline=readFileSync(new URL('../migrations/20261015002504_standalone_fulfillment_extraction.sql',import.meta.url),'utf8');
 const f=await seedProcessorFixture({query:(...args)=>db.query(...args),exec:async sql=>{await db.exec(sql);if(sql===baseline){for(const name of readdirSync(new URL('../migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')&&!n.endsWith('_standalone_fulfillment_extraction.sql')).sort())await db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));}}});await root();
 await db.exec('create schema if not exists extensions; create extension if not exists pgcrypto; alter extension pgcrypto set schema extensions');
 // The candidate includes warehouse holds/packing/dispatch too. Install that
 // real chain with Main's extension layout, not merely its tax subset.
 for(const file of ['proposed-warehouse-route-preview.sql','proposed-warehouse-booking-review.sql','proposed-warehouse-booking.sql','proposed-warehouse-packing-handoff.sql','proposed-warehouse-dispatch.sql'])await db.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 eq(await value("select to_regprocedure('public.digest(bytea,text)') is null value"),true);
 eq(await value("select position('pg_catalog.sha256' in pg_get_functiondef('app_private.warehouse_order_fingerprint(uuid,uuid)'::regprocedure))>0 value"),true);
 for(const file of ['proposed-opening-inventory-review.sql','proposed-inventory-categories.sql','proposed-item-tax-quotes.sql','proposed-tax-profiles.sql'])await db.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 // Install the complete existing supplier flow; no successful provider or
 // order-creation substitutes are used by the tax adapters.
 for(const file of ['proposed-shared-stock-assembly-hold.sql','proposed-mixed-kit-minimum-evaluator.sql','proposed-mixed-kit-account-context.sql','proposed-mixed-kit-policy-binding.sql','proposed-mixed-kit-order-gateway.sql','proposed-mixed-kit-order-api.sql','proposed-shared-stock-checkout.sql','proposed-shared-stock-assembly-manifest.sql','proposed-shared-stock-inspection-delegation.sql','proposed-shared-stock-assembly-completion.sql','proposed-shared-stock-order-handoff-plan.sql','proposed-shared-stock-order-finalization.sql','proposed-shared-stock-order-api.sql','proposed-shared-stock-staff-api.sql','proposed-shared-stock-request-discovery.sql','proposed-shared-stock-packing-trace.sql','proposed-shared-stock-payment-release.sql','proposed-shared-stock-live-payment.sql','proposed-client-purchasing.sql','proposed-supplier-backorders.sql'])await db.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 for(const file of ['proposed-tax-sources.sql','proposed-tax-calculation-jobs.sql','proposed-tax-checkout.sql','proposed-tax-reporting.sql','proposed-mixed-kit-tax.sql'])await db.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 await actor(f.owner);
 const input={register:f.register,location:f.location,method:'local_handover',region:'NV',lines:[{variant_id:f.variant,batch_id:f.batch,quantity:2}],discount:0,customer:{name:'Fictional tax buyer'},organization:null};
 const prepare=(key=id(sequence++),payload=input)=>value("select public.prepare_fulfillment_tax_review('pos',$1,$2,$3) value",[f.tenant,JSON.stringify(payload),key]);
 eq((await prepare()).status,'legacy');
 const profile={engine:'manual',enabled:true,manual_rate_millionths:75000,manual_regions:['NV'],shipping_taxable:false,stripe_provider_id:null};
 await value('select public.save_fulfillment_tax_profile($1,$2,0,$3) value',[f.tenant,JSON.stringify(profile),id(sequence++)]);
 await value("select public.save_fulfillment_item_settings($1,$2,'medical-supplies','taxable',null,0,null,$3) value",[f.tenant,f.product,id(sequence++)]);
 const key=id(sequence++),manual=await prepare(key);eq(manual.status,'calculated');eq(manual.tax_cents,150);eq(manual.total_cents,2150);eq(manual.lines[0].quantity,2);eq(manual.lines[0].amount_cents,2000);eq(await prepare(key),manual);
 await denied(()=>prepare(key,{...input,discount:1}),'23505');await actor(f.outsider);await denied(()=>prepare(key),'42501');await actor(f.owner);
 await denied(()=>value('select public.read_tax_calculation_job_service($1) value',[manual.job_id]),'42501');
 await root();eq(Number(await value('select count(*) value from public.pos_quotes')),0);eq(await value('select quantity_available value from public.batches where id=$1',[f.batch]),20);
 await actor(f.owner);
 const quote=key=>value("select public.pos_quote_v5($1,$2,$3,'local_handover','US','NV',$4,0,$5,null,$6) value",[f.tenant,f.register,f.location,JSON.stringify(input.lines),JSON.stringify(input.customer),key]);
 const manualQuote=await quote(key);eq(manualQuote.tax_cents,150);eq(manualQuote.total_cents,2150);eq((await quote(key)).quote_id,manualQuote.quote_id);
 await denied(()=>value("select public.pos_quote_v4($1,$2,$3,'local_handover','US','NV',$4,0,$5,null,$6) value",[f.tenant,f.register,f.location,JSON.stringify(input.lines),JSON.stringify(input.customer),id(sequence++)]),'23514');
 await root();
 await db.query("update public.payment_providers set external_account_id='acct_TaxSyntheticOnly' where id=$1",[f.stripe]);await actor(f.owner);
 await value('select public.save_fulfillment_tax_profile($1,$2,1,$3) value',[f.tenant,JSON.stringify({...profile,engine:'stripe_tax',stripe_provider_id:f.stripe}),id(sequence++)]);
 await denied(()=>prepare(),'23514');
 await value("select public.save_fulfillment_product_tax_code($1,$2,'txcd_99999999','Fictional physical goods',0,$3) value",[f.tenant,f.product,id(sequence++)]);
 const automaticKey=id(sequence++),automatic=await prepare(automaticKey);eq(automatic.status,'prepared');eq(automatic.tax_cents,null);eq(automatic.total_cents,null);
 await service();const job=await value('select public.read_tax_calculation_job_service($1) value',[automatic.job_id]);eq(job.source.lines[0].tax_code,'txcd_99999999');eq(job.source.profile.stripe_environment,'test');
 const receipt={engine:'stripe_tax',tenant_id:f.tenant,job_id:job.job_id,source_hash:job.source_hash,provider_id:f.stripe,merchant_account_id:'acct_TaxSyntheticOnly',environment:'test',calculation_id:'taxcalc_FictionalOnly',expires_at:job.expires_at,provider_expires_at:new Date(Date.parse(job.expires_at)+86400000).toISOString(),currency:'USD',subtotal_cents:2000,shipping_cents:0,tax_cents:140,total_cents:2140,manual_rate_millionths:null,
 lines:[{reference:job.source.lines[0].reference,amount_cents:2000,tax_cents:140,tax_code:'txcd_99999999',reasons:['standard_rated']}],shipping_tax_cents:0,not_collecting:false};
 const seal=data=>value('select public.seal_stripe_tax_calculation($1,$2) value',[job.job_id,JSON.stringify(data)]);
 await denied(()=>seal({...receipt,tenant_id:f.otherTenant}),'23514');await denied(()=>seal({...receipt,total_cents:1}),'23514');await denied(()=>seal({...receipt,merchant_account_id:'acct_Wrong'}),'23514');
 await denied(()=>seal({...receipt,lines:[{...receipt.lines[0],amount_cents:1}]}),'23514');
 await denied(()=>seal({...receipt,calculation_id:null}),'23514');await denied(()=>seal({...receipt,extra_authority:true}),'23514');
 eq(await seal(receipt),true);eq(await seal(receipt),true);await denied(()=>seal({...receipt,calculation_id:'taxcalc_Changed'}),'23505');
 await actor(f.owner);const visible=await value("select public.read_fulfillment_tax_review('pos',$1,$2) value",[f.tenant,automaticKey]);eq(visible.status,'calculated');eq(visible.tax_cents,140);eq('merchant_account_id'in visible,false);eq('source'in visible,false);
 const automaticQuote=await quote(automaticKey);eq(automaticQuote.tax_cents,140);eq(automaticQuote.total_cents,2140);eq((await quote(automaticKey)).quote_id,automaticQuote.quote_id);eq((await quote(key)).quote_id,manualQuote.quote_id);
 await root();eq(await value('select tax_rate_millionths value from public.pos_quotes where id=$1',[automaticQuote.quote_id]),null);eq(Number(await value('select count(*) value from public.pos_quotes')),2);eq(await value('select quantity_available value from public.batches where id=$1',[f.batch]),20);await actor(f.owner);
 await root();eq(await value("select has_table_privilege('authenticated','app_private.fulfillment_tax_jobs','SELECT,INSERT,UPDATE,DELETE') value"),false);await denied(()=>db.query('delete from app_private.fulfillment_tax_results where job_id=$1',[job.job_id]),'42501');
 // A genuine approved legacy supplier catalog exercises the actual standard
 // order writer and its stock ledger, independently of the POS finalizer.
 const customer=id(sequence++),address=id(sequence++),account=id(sequence++);
 await db.query('update public.products set public_visible=true where id=$1',[f.product]);
 await db.query("insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled) values($1,'tax-synthetic','Fictional tax supplier',true)",[f.tenant]);
 await db.query("insert into public.customers(id,tenant_id,email) values($1,$2,'buyer@example.test')",[customer,f.tenant]);
 await db.query("insert into public.customer_addresses(id,tenant_id,customer_id,line1,city,region,postal_code,country) values($1,$2,$3,'20 Example Street','Reno','NV','89501','US')",[address,f.tenant,customer]);
 await db.query("insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,currency,shipping_cents,tax_basis_points,fulfillment_location_id) values($1,$2,$3,$4,'Fictional approved buyer',true,'USD',2400,0,$5)",[account,f.tenant,customer,address,f.location]);
 await db.query('insert into public.bulk_buyer_members(account_id,user_id) values($1,$2)',[account,f.outsider]);
 await db.query("insert into public.bulk_buyer_catalog(tenant_id,account_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity,active) values($1,$2,$3,$4,1000,1,1,20,true)",[f.tenant,account,f.variant,f.batch]);
 await actor(f.owner);await value('select public.save_fulfillment_tax_profile($1,$2,2,$3) value',[f.tenant,JSON.stringify(profile),id(sequence++)]);
 await actor(f.outsider);const supplierKey=id(sequence++),supplierInput={lines:input.lines,notes:'',portal:'tax-synthetic'};
 const supplierReview=await value("select public.prepare_fulfillment_tax_review('supplier',$1,$2,$3) value",[account,JSON.stringify(supplierInput),supplierKey]);eq(supplierReview.tax_cents,150);eq(supplierReview.total_cents,4550);
 const submit=()=>value('select public.submit_bulk_buyer_order($1,$2,$3,4550,\'\') value',[supplierKey,account,JSON.stringify(input.lines)]);
 const submitted=await submit();eq(submitted.total_cents,4550);eq((await submit()).order_id,submitted.order_id);
 await root();eq(await value('select quantity_available value from public.batches where id=$1',[f.batch]),18);eq(Number(await value('select count(*) value from app_private.fulfillment_checkout_tax where order_id=$1',[submitted.order_id])),1);
 await actor(f.owner);await value('select public.save_fulfillment_tax_profile($1,$2,3,$3) value',[f.tenant,JSON.stringify({...profile,engine:'stripe_tax',stripe_provider_id:f.stripe}),id(sequence++)]);
 await actor(f.outsider);const paidKey=id(sequence++),taxed=await value("select public.prepare_fulfillment_tax_review('supplier',$1,$2,$3) value",[account,JSON.stringify(supplierInput),paidKey]);
 await service();const paidJob=await value('select public.read_tax_calculation_job_service($1) value',[taxed.job_id]);
 const paidReceipt={...receipt,job_id:paidJob.job_id,source_hash:paidJob.source_hash,calculation_id:'taxcalc_FictionalSupplier',expires_at:paidJob.expires_at,shipping_cents:2400,total_cents:4540,lines:[{...receipt.lines[0],reference:paidJob.source.lines[0].reference}]};
 eq(await value('select public.seal_stripe_tax_calculation($1,$2) value',[paidJob.job_id,JSON.stringify(paidReceipt)]),true);
 await actor(f.outsider);const paidOrder=await value("select public.submit_bulk_buyer_order($1,$2,$3,4540,'') value",[paidKey,account,JSON.stringify(input.lines)]);
 await denied(()=>value('select public.claim_tax_report_service($1) value',[paidJob.job_id]),'42501');
 await service();const claim=()=>value('select public.claim_tax_report_service($1) value',[paidJob.job_id]);eq((await claim()).status,'awaiting_verified_payment');
 await root();const tx=id(sequence++);await db.query("insert into public.payment_transactions(id,tenant_id,order_id,provider_id,provider_type,external_id,status,amount_cents,currency)values($1,$2,$3,$4,'stripe_connect','pi_TaxSynthetic','pending',4540,'USD')",[tx,f.tenant,paidOrder.order_id,f.stripe]);
 await service();eq(await value("select reason value from public.process_verified_payment_webhook('stripe_connect','pi_TaxSynthetic','evt_TaxPaid','payment_intent.succeeded','paid','{}',$1,$2,$3,$4,'acct_TaxSyntheticOnly',4540,'USD',repeat('a',64))",[f.tenant,paidOrder.order_id,tx,f.stripe]),'synced');
 const saleReport=await claim();eq(saleReport.kind,'sale');eq((await claim()).status,'busy');
 const taxReport={transaction_id:'tax_SyntheticSale',reference:saleReport.reference,environment:'test',merchant_account_id:'acct_TaxSyntheticOnly',currency:'USD',kind:'sale',original_transaction:null,total_cents:4540};
 const complete=(lease,data)=>value('select public.complete_tax_report_service($1,$2,$3) value',[paidJob.job_id,lease,JSON.stringify(data)]);
 await denied(()=>complete(saleReport.lease_token,{...taxReport,total_cents:1}),'23514');eq(await complete(saleReport.lease_token,taxReport),true);eq(await complete(saleReport.lease_token,taxReport),true);eq((await claim()).status,'current');
 eq(await value('select public.list_pending_tax_reports_service() value'),[]);
 const refund=(amount,event)=>value("select public.process_stripe_financial_event($1,$2,'stripe_connect','acct_TaxSyntheticOnly',$3,$4,'pi_TaxSynthetic','ch_TaxSynthetic','pi_TaxSynthetic',4540,'USD',$5,null,null,$6,'charge.refunded',now(),repeat('b',64)) value",[f.tenant,f.stripe,tx,paidOrder.order_id,amount,event]);
 await refund(100,'evt_TaxRefund100');await refund(50,'evt_TaxRefund50');const reversed=await claim();eq(reversed.refund_cents,100);eq(reversed.cumulative_refunded_cents,100);eq(reversed.original_transaction,'tax_SyntheticSale');
 const reverseReceipt={...taxReport,transaction_id:'tax_SyntheticRefund100',reference:reversed.reference,kind:'refund',original_transaction:'tax_SyntheticSale',total_cents:-100};
 eq(await complete(reversed.lease_token,reverseReceipt),true);await refund(100,'evt_TaxRefund100Again');eq((await claim()).status,'current');
 await refund(200,'evt_TaxRefund200');const secondRefund=await claim();eq(secondRefund.refund_cents,100);
 await root();await db.query("update app_private.fulfillment_tax_reports set lease_until=now()-interval '1 second',attempt_started_at=now()-interval '24 hours'where job_id=$1",[paidJob.job_id]);await service();eq((await claim()).status,'review_required');
 // Registered, quality-released stock and independently reviewed buyer prices
 // exercise upfront backorders through the complete existing public API.
 await root();await db.query("insert into public.profiles(id,display_name)values($1,'Fictional seller')",[f.owner]);
 await db.query("insert into public.tenant_members(tenant_id,user_id,role,status,access_origin)values($1,$2,'owner','active','tenant')",[f.tenant,f.owner]);
 await db.query('insert into public.bulk_warehouse_members(tenant_id,user_id)values($1,$2)',[f.tenant,f.owner]);
 await db.query("insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by)values($1,'client',$2,'manager',$3)",[f.location,id(40),f.owner]);
 await actor(f.owner);await value('select public.save_fulfillment_tax_profile($1,$2,4,$3) value',[f.tenant,JSON.stringify(profile),id(sequence++)]);
 const draft=await value('select public.create_fulfillment_product_draft($1,$2,$3) value',[f.tenant,JSON.stringify({name:'Fictional backorder cosmetic',slug:'tax-backorder-cosmetic',family_code:'TXBACK',category:'cosmetics',classification:'cosmetic',requires_age_gate:false,packs:[{units_per_pack:6,price_cents:1000}]}),id(sequence++)]);
 const pack=draft.variants[0],publication=await value('select public.read_fulfillment_product_publication($1,$2) value',[f.tenant,draft.product_id]);
 await value('select public.mark_fulfillment_product_catalog_ready($1,$2,$3,$4,$5) value',[f.tenant,draft.product_id,JSON.stringify(publication),JSON.stringify({reference:'FICTIONAL-TAX-PUBLICATION',notes:'Synthetic only',identity_checked:true,prices_checked:true,compliance_checked:true}),id(sequence++)]);
 const received=await value('select public.receive_fulfillment_product_packages($1,null,$2,$3,$4) value',[f.tenant,f.location,JSON.stringify({variant_id:pack.variant_id,receiving_reference:'FICTIONAL-TAX-LOT',supplier_lot_number:'FICTIONAL-TAX',package_count:1,manufactured_at:'2025-01-01',expires_at:'2099-01-01'}),id(sequence++)]);
 await root();const stamp=await value('select updated_at::text value from public.batches where id=$1',[received.batch_id]);await actor(f.owner);
 await value('select public.review_fulfillment_package_quality($1,null,$2,$3,$4,$5,$6) value',[f.tenant,f.location,received.receipt_id,stamp,JSON.stringify({decision:'release',package_count:1,inspection_reference:'FICTIONAL-QC',review_notes:'Synthetic only',identity_checked:true,condition_checked:true,expiry_checked:true}),id(sequence++)]);
 await root();await db.query("update app_private.organization_pricing_settings set mode='organization_tier'where tenant_id=$1",[f.tenant]);await actor(f.owner);
 const priceReview=await value('select public.read_fulfillment_pack_tier_price_review($1,$2) value',[f.tenant,pack.variant_id]);
 await value('select public.approve_fulfillment_pack_tier_price($1,$2,$3,$4,$5,$6) value',[f.tenant,pack.variant_id,JSON.stringify(priceReview),JSON.stringify({tier_2:{unit_price_cents:1000,minimum_quantity:1,quantity_increment:1,maximum_quantity:20},tier_3:null}),JSON.stringify({reference:'FICTIONAL-TAX-PRICE',notes:'Synthetic only',identity_checked:true,prices_checked:true,package_rules_checked:true}),id(sequence++)]);
 await root();await db.query("update public.bulk_buyer_accounts set pricing_tier='tier_2',commercial_version=commercial_version+1 where id=$1",[account]);await db.query("update app_private.organization_pricing_settings set mode='organization_tier'where tenant_id=$1",[f.tenant]);await actor(f.owner);
 const catalogReview=await value('select public.read_fulfillment_buyer_catalog_review($1,$2,$3,$4) value',[f.tenant,account,pack.variant_id,received.batch_id]);
 await value('select public.confirm_fulfillment_buyer_catalog($1,$2,$3,$4,$5,$6,$7,$8) value',[f.tenant,account,pack.variant_id,received.batch_id,JSON.stringify(catalogReview),JSON.stringify({unit_price_cents:1000,minimum_quantity:1,quantity_increment:1,maximum_quantity:20,price_tiers:[]}),JSON.stringify({reference:'FICTIONAL-TAX-CATALOG',notes:'Synthetic only',account_source_checked:true,pack_lot_checked:true,prices_checked:true}),id(sequence++)]);
 await root();const live=id(sequence++);await db.query("insert into public.payment_providers(id,tenant_id,provider_type,display_name,status,environment,onboarding_status,health_status,external_account_id,config_public,config_secret_ref)values($1,$2,'stripe_direct','Fictional live precondition','active','live','connected','healthy','acct_TaxBackorderFictional','{\"liveDirectMode\":true,\"merchantAccountVerified\":true,\"webhookVerified\":true}','synthetic-only')",[live,f.tenant]);
 await db.query('insert into app_private.shared_stock_live_payment_accounts(account_id,provider_id)values($1,$2)',[account,live]);await actor(f.outsider);
 const backKey=id(sequence++),selection={[pack.variant_id]:2};
 const backTax=await value("select public.prepare_fulfillment_tax_review('backorder',$1,$2,$3) value",[account,JSON.stringify({selection}),backKey]);eq(backTax.tax_cents,150);eq(backTax.total_cents,4550);
 const backReview=(await value("select public.supplier_backorder_checkout($1,$2,'review',$3) value",[account,backKey,JSON.stringify(selection)])).review;eq(backReview.tax_cents,150);
 const backConfirm=()=>value("select public.supplier_backorder_checkout($1,$2,'confirm',$3) value",[account,backKey,JSON.stringify(backReview)]);
 const backOrder=(await backConfirm()).document;eq(backOrder.review.total_cents,4550);eq((await backConfirm()).document.order_id,backOrder.order_id);
 await root();eq(await value('select quantity_available value from public.batches where id=$1',[received.batch_id]),1);eq(Number(await value('select count(*) value from public.order_inventory_reservations where order_id=$1',[backOrder.order_id])),0);
 await db.query("update app_private.organization_pricing_settings set mode='standard'where tenant_id=$1",[f.tenant]);await db.query('update public.pos_registers set accepts_cash=true where id=$1',[f.register]);
 await actor(f.owner);await value('select public.save_fulfillment_tax_profile($1,$2,5,$3) value',[f.tenant,JSON.stringify({...profile,engine:'stripe_tax',stripe_provider_id:live}),id(sequence++)]);
 const cashKey=id(sequence++),cashReview=await prepare(cashKey);await service();const cashJob=await value('select public.read_tax_calculation_job_service($1) value',[cashReview.job_id]);
 const cashCalculation={...receipt,job_id:cashJob.job_id,source_hash:cashJob.source_hash,provider_id:live,merchant_account_id:'acct_TaxBackorderFictional',environment:'live',calculation_id:'taxcalc_CashFictional',expires_at:cashJob.expires_at,tax_cents:150,total_cents:2150,lines:[{...receipt.lines[0],reference:cashJob.source.lines[0].reference,tax_cents:150}]};
 await value('select public.seal_stripe_tax_calculation($1,$2) value',[cashJob.job_id,JSON.stringify(cashCalculation)]);await actor(f.owner);const cashQuote=await quote(cashKey);
 const cashSession=await value('select public.open_pos_register_session($1,10000,$2) value',[f.register,id(sequence++)]),cashRequest=id(sequence++);
 const takeCash=()=>value('select public.complete_pos_cash_sale($1,1,$2,2200,$3) value',[cashQuote.quote_id,cashSession.session_id,cashRequest]);
 const cashSale=await takeCash();eq(cashSale.status,'paid');eq((await takeCash()).sale_id,cashSale.sale_id);
 await service();const cashReport=await value('select public.claim_tax_report_service($1) value',[cashJob.job_id]);eq(cashReport.status,'claimed');eq(cashReport.kind,'sale');
 await root();eq(Number(await value('select count(*) value from public.payment_transaction_reconciliation_proofs where order_id=$1',[cashSale.order_id])),0);eq(await value('select quantity_available value from public.batches where id=$1',[f.batch]),14);
 await actor(f.owner);const reporting=await value('select public.read_fulfillment_tax_reporting($1) value',[f.tenant]);eq(reporting.items.some(r=>r.job_id===cashJob.job_id&&r.state==='pending'),true);await actor(f.outsider);await denied(()=>value('select public.read_fulfillment_tax_reporting($1) value',[f.tenant]),'42501');
 await actor(f.owner);await value('select public.save_fulfillment_tax_profile($1,$2,6,$3) value',[f.tenant,JSON.stringify(profile),id(sequence++)]);await root();
 // A mixed-kit review gets its own tax reference. Only the later explicit
 // registration binds that review to the order key, without creating an order.
 await db.query("update app_private.organization_pricing_settings set mode='organization_tier'where tenant_id=$1",[f.tenant]);
 await db.query('update public.bulk_buyer_catalog set active=false,version=version+1 where account_id=$1 and variant_id=$2',[account,f.variant]);
 await actor(f.owner);await root();
 const policyContext=await value('select app_private.mixed_kit_policy_review_context($1,$2) value',[f.tenant,account]);
 await value('select app_private.confirm_mixed_kit_policy_review($1,$2,$3,$4,$5) value',[f.tenant,account,JSON.stringify(policyContext),JSON.stringify({reference:'FICTIONAL-TAX-MIXED',account_source_checked:true,quantity_rule_checked:true,independent_price_terms_required:true}),id(sequence++)]);
 await actor(f.outsider);const mixedLines=[{variant_id:pack.variant_id,batch_id:received.batch_id,quantity:1}],mixedTaxKey=id(sequence++),mixedInput={lines:mixedLines,notes:null,portal:'tax-synthetic'};
 const mixedTax=await value("select public.prepare_fulfillment_tax_review('supplier',$1,$2,$3) value",[account,JSON.stringify(mixedInput),mixedTaxKey]);eq(mixedTax.tax_cents,75);eq(mixedTax.total_cents,3475);
 const mixedPointer={job_id:mixedTax.job_id,request_id:mixedTaxKey,source_hash:mixedTax.source_hash,engine:'manual'},mixedPayload={...mixedInput,expected_total:3475};
 const mixedReview=await value('select public.review_mixed_kit_tax_order($1,$2,$3) value',[account,JSON.stringify(mixedPayload),JSON.stringify(mixedPointer)]);eq(mixedReview.tax_review,mixedPointer);eq(mixedReview.totals.tax_cents,75);
 await denied(()=>value('select public.review_mixed_kit_tax_order($1,$2,$3) value',[account,JSON.stringify(mixedPayload),JSON.stringify({...mixedPointer,source_hash:'f'.repeat(64)})]),'23514');
 const oldReview=await value('select public.review_mixed_kit_order($1,$2) value',[account,JSON.stringify({...mixedInput,expected_total:3400})]);
 await denied(()=>value('select public.register_mixed_kit_order($1,$2,$3) value',[account,id(sequence++),JSON.stringify(oldReview)]),'23514');
 const mixedOrderKey=id(sequence++),registerMixed=()=>value('select public.register_mixed_kit_order($1,$2,$3) value',[account,mixedOrderKey,JSON.stringify(mixedReview)]);
 const savedMixed=await registerMixed();eq(savedMixed.request.base_intent.state,'prepared');eq((await registerMixed()).request.review,mixedReview);
 await root();eq(Number(await value('select count(*) value from public.bulk_buyer_orders where account_id=$1 and request_id=$2',[account,mixedOrderKey])),0);await actor(f.outsider);
 const confirmedMixed=await value('select public.confirm_mixed_kit_order($1,$2) value',[account,mixedOrderKey]);eq(confirmedMixed.document.request.base_intent.state,'submitted');
 const mixedOrder=confirmedMixed.document.request.confirmation.order_id;eq((await value('select public.confirm_mixed_kit_order($1,$2) value',[account,mixedOrderKey])).document.request.confirmation.order_id,mixedOrder);
 await root();eq(await value('select quantity_available value from public.batches where id=$1',[received.batch_id]),0);eq(await value('select tax_cents value from public.orders where id=$1',[mixedOrder]),75);
 eq(await value("select has_table_privilege('authenticated','app_private.mixed_kit_tax_bindings','SELECT,INSERT,UPDATE,DELETE') value"),false);
 await actor(f.owner);
 const replenished=await value('select public.receive_fulfillment_product_packages($1,null,$2,$3,$4) value',[f.tenant,f.location,JSON.stringify({variant_id:pack.variant_id,receiving_reference:'FICTIONAL-TAX-SECOND-LOT',supplier_lot_number:'FICTIONAL-SECOND',package_count:1,manufactured_at:'2025-01-01',expires_at:'2099-01-01'}),id(sequence++)]);
 await root();const replenishedStamp=await value('select updated_at::text value from public.batches where id=$1',[replenished.batch_id]);await actor(f.owner);
 await value('select public.review_fulfillment_package_quality($1,null,$2,$3,$4,$5,$6) value',[f.tenant,f.location,replenished.receipt_id,replenishedStamp,JSON.stringify({decision:'release',package_count:1,inspection_reference:'FICTIONAL-SECOND-QC',review_notes:'Synthetic only',identity_checked:true,condition_checked:true,expiry_checked:true}),id(sequence++)]);
 const replenishedCatalog=await value('select public.read_fulfillment_buyer_catalog_review($1,$2,$3,$4) value',[f.tenant,account,pack.variant_id,replenished.batch_id]);
 await value('select public.confirm_fulfillment_buyer_catalog($1,$2,$3,$4,$5,$6,$7,$8) value',[f.tenant,account,pack.variant_id,replenished.batch_id,JSON.stringify(replenishedCatalog),JSON.stringify({unit_price_cents:1000,minimum_quantity:1,quantity_increment:1,maximum_quantity:20,price_tiers:[]}),JSON.stringify({reference:'FICTIONAL-SECOND-CATALOG',notes:'Synthetic only',account_source_checked:true,pack_lot_checked:true,prices_checked:true}),id(sequence++)]);
 await root();const newPolicyContext=await value('select app_private.mixed_kit_policy_review_context($1,$2) value',[f.tenant,account]);
 await value('select app_private.confirm_mixed_kit_policy_review($1,$2,$3,$4,$5) value',[f.tenant,account,JSON.stringify(newPolicyContext),JSON.stringify({reference:'FICTIONAL-SECOND-POLICY',account_source_checked:true,quantity_rule_checked:true,independent_price_terms_required:true}),id(sequence++)]);await actor(f.owner);
 await value("select public.save_fulfillment_product_tax_code($1,$2,'txcd_99999999','Fictional cosmetic',0,$3) value",[f.tenant,draft.product_id,id(sequence++)]);
 await value('select public.save_fulfillment_tax_profile($1,$2,7,$3) value',[f.tenant,JSON.stringify({...profile,engine:'stripe_tax',stripe_provider_id:f.stripe}),id(sequence++)]);
 await actor(f.outsider);const automaticMixedTaxKey=id(sequence++),automaticMixedInput={lines:[{variant_id:pack.variant_id,batch_id:replenished.batch_id,quantity:1}],notes:null,portal:'tax-synthetic'};
 const automaticMixed=await value("select public.prepare_fulfillment_tax_review('supplier',$1,$2,$3) value",[account,JSON.stringify(automaticMixedInput),automaticMixedTaxKey]);eq(automaticMixed.status,'prepared');
 const automaticPointer={job_id:automaticMixed.job_id,request_id:automaticMixedTaxKey,source_hash:automaticMixed.source_hash,engine:'stripe_tax'},automaticPayload={...automaticMixedInput,expected_total:3490};
 await denied(()=>value('select public.review_mixed_kit_tax_order($1,$2,$3) value',[account,JSON.stringify(automaticPayload),JSON.stringify(automaticPointer)]),'23514');
 await service();const automaticMixedJob=await value('select public.read_tax_calculation_job_service($1) value',[automaticMixed.job_id]);
 const automaticMixedReceipt={...receipt,job_id:automaticMixed.job_id,source_hash:automaticMixed.source_hash,calculation_id:'taxcalc_MixedFictional',expires_at:automaticMixedJob.expires_at,subtotal_cents:1000,shipping_cents:2400,tax_cents:90,total_cents:3490,
  lines:[{reference:automaticMixedJob.source.lines[0].reference,amount_cents:1000,tax_cents:90,tax_code:'txcd_99999999',reasons:['standard_rated']}]};
 await value('select public.seal_stripe_tax_calculation($1,$2) value',[automaticMixed.job_id,JSON.stringify(automaticMixedReceipt)]);await actor(f.outsider);
 const automaticMixedReview=await value('select public.review_mixed_kit_tax_order($1,$2,$3) value',[account,JSON.stringify(automaticPayload),JSON.stringify(automaticPointer)]);eq(automaticMixedReview.totals.tax_cents,90);
 const automaticOrderKey=id(sequence++);await value('select public.register_mixed_kit_order($1,$2,$3) value',[account,automaticOrderKey,JSON.stringify(automaticMixedReview)]);
 const automaticConfirmed=await value('select public.confirm_mixed_kit_order($1,$2) value',[account,automaticOrderKey]);eq(automaticConfirmed.document.request.base_intent.state,'submitted');
 const automaticOrder=automaticConfirmed.document.request.confirmation.order_id;
 eq((await value('select public.read_mixed_kit_order_request($1,$2) value',[account,mixedOrderKey])).request.confirmation.order_id,mixedOrder);
 await root();eq(await value('select tax_cents value from public.orders where id=$1',[automaticOrder]),90);eq(await value('select sales_tax_rate_millionths value from public.orders where id=$1',[automaticOrder]),null);eq(await value('select quantity_available value from public.batches where id=$1',[replenished.batch_id]),0);
 await denied(()=>db.query("insert into public.payment_transactions(tenant_id,order_id,provider_id,provider_type,status,amount_cents,currency)values($1,$2,$3,'stripe_direct','pending',3490,'USD')",[f.tenant,automaticOrder,live]),'23514');
 await actor(f.owner);await denied(()=>value('select public.read_mixed_kit_order_request($1,$2) value',[account,automaticOrderKey]),'42501');
 await value('select public.save_fulfillment_tax_profile($1,$2,8,$3) value',[f.tenant,JSON.stringify(profile),id(sequence++)]);await root();
 // Existing explicit sandbox enrollment remains separate from the company's
 // new tax profile and cannot be used to collect a live payment.
 await db.query("update app_private.organization_pricing_settings set mode='standard'where tenant_id=$1",[f.tenant]);
 const sandboxAccount=id(sequence++),sandboxProvider=id(sequence++),sandboxKey=id(sequence++);
 await db.query("insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,currency,shipping_cents,tax_basis_points,fulfillment_location_id)values($1,$2,$3,$4,'Fictional preserved sandbox',true,'USD',2400,0,$5)",[sandboxAccount,f.tenant,customer,address,f.location]);
 await db.query('insert into public.bulk_buyer_members(account_id,user_id)values($1,$2)',[sandboxAccount,f.outsider]);
 await db.query("insert into public.bulk_buyer_catalog(tenant_id,account_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity,active)values($1,$2,$3,$4,1000,1,1,20,true)",[f.tenant,sandboxAccount,f.variant,f.batch]);
 await db.query("insert into public.payment_providers(id,tenant_id,provider_type,display_name,status,environment,onboarding_status,health_status,external_account_id,config_secret_ref,config_public)values($1,$2,'stripe_direct','Fictional preserved test processor','active','test','connected','healthy','acct_PreservedTaxSandbox','synthetic-only','{\"testMode\":true}')",[sandboxProvider,f.tenant]);
 await db.query('insert into app_private.shared_stock_test_payment_accounts(account_id,provider_id)values($1,$2)',[sandboxAccount,sandboxProvider]);await actor(f.outsider);
 eq((await value("select public.prepare_fulfillment_tax_review('supplier',$1,$2,$3) value",[sandboxAccount,JSON.stringify({lines:input.lines.map(l=>({...l,quantity:1})),notes:'',portal:'tax-synthetic'}),sandboxKey])).status,'legacy');
 const sandboxOrder=await value("select public.submit_bulk_buyer_order($1,$2,$3,3400,'') value",[sandboxKey,sandboxAccount,JSON.stringify(input.lines.map(l=>({...l,quantity:1})))]);eq(sandboxOrder.total_cents,3400);
 await root();eq(await value('select tax_cents value from public.orders where id=$1',[sandboxOrder.order_id]),0);
 await denied(()=>db.query("insert into public.payment_transactions(tenant_id,order_id,provider_id,provider_type,status,amount_cents,currency)values($1,$2,$3,'stripe_direct','pending',3400,'USD')",[f.tenant,sandboxOrder.order_id,live]),'23514');
 await db.query("insert into public.payment_transactions(tenant_id,order_id,provider_id,provider_type,status,amount_cents,currency)values($1,$2,$3,'stripe_direct','pending',3400,'USD')",[f.tenant,sandboxOrder.order_id,sandboxProvider]);checks++;
 if(native){
  await db.query("update app_private.organization_pricing_settings set mode='standard'where tenant_id=$1",[f.tenant]);
  await actor(f.owner);const raceKey=id(sequence++);await prepare(raceKey);
  const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();nativeClients.push(c);await c.query("set role authenticated;set request.jwt.claim.role='authenticated'");await c.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.owner,role:'authenticated'})]);return c;};
  const a=await connect(),b=await connect(),statement="select public.pos_quote_v5($1,$2,$3,'local_handover','US','NV',$4,0,$5,null,$6) value",args=[f.tenant,f.register,f.location,JSON.stringify(input.lines),JSON.stringify(input.customer),raceKey];
  await a.query('begin');const first=(await a.query(statement,args)).rows[0].value;
  const pid=(await b.query('select pg_backend_pid() pid')).rows[0].pid;let settled=false;const competing=b.query(statement,args).finally(()=>settled=true);
  await root();let blocked=false;for(let n=0;n<60;n++){const wait=await value("select wait_event_type='Lock' value from pg_stat_activity where pid=$1",[pid]);if(wait){blocked=true;break;}await delay(50);}
  eq(blocked,true);eq(settled,false);await a.query('commit');const second=(await competing).rows[0].value;eq(second.quote_id,first.quote_id);
  eq(Number(await value('select count(*) value from public.pos_quotes where request_id=$1',[raceKey])),1);
 }
 console.log(`Tax calculation jobs: ${checks} ${native?'native':'embedded'} PostgreSQL checks passed. Actual POS/supplier/backorder checkout, verified payment reporting, monotonic refund reversal and original retries; no hosted traffic.`);
}catch(error){console.error(JSON.stringify({message:error.message,code:error.code,where:error.where,position:error.position,stack:error.code?.length===5?undefined:error.stack,query:error.query?.slice(-700)},null,2));process.exitCode=1;}finally{
 await db.close();if(cluster){
  const keepAlive=setInterval(()=>{},1000),bounded=async(p,label,ms=15000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error(label)),ms))]);}finally{clearTimeout(timer);}};
  try{
   await bounded(Promise.allSettled(nativeClients.map(c=>c.end())),'Owned client shutdown timed out');
   if(process.platform==='win32'){
    const {nativePgCtl}=await import('./helpers/owned-postgres-lifecycle.mjs'),ownedProcess=cluster.process;
    assert.equal(dirname(await realpath(clusterRoot)),await realpath(tmpdir()));assert.ok(clusterRoot.startsWith(join(tmpdir(),'solseal-tax-')));
    await promisify(execFileCallback)(nativePgCtl,['-D',join(clusterRoot,'data'),'-m','fast','-w','stop'],{windowsHide:true,timeout:30000});
    if(ownedProcess&&ownedProcess.exitCode===null)await bounded(new Promise(done=>ownedProcess.once('exit',done)),'Owned postmaster exit not observed');
    // The library's Windows stop waits for a future exit event even if pg_ctl
    // already stopped this exact owned child. Clear only that exited handle.
    if(ownedProcess){assert.notEqual(ownedProcess.exitCode,null);cluster.process=undefined;}
   }else await bounded(cluster.stop(),'Owned postmaster shutdown timed out',30000);
   assert.equal(dirname(await realpath(clusterRoot)),await realpath(tmpdir()));assert.ok(clusterRoot.startsWith(join(tmpdir(),'solseal-tax-')));await bounded(rm(clusterRoot,{recursive:true,force:true}),'Owned cluster removal timed out',30000);console.log('Owned disposable tax database stopped and removed.');
  }finally{clearInterval(keepAlive);}
 }
}
