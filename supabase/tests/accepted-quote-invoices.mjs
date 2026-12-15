import assert from'node:assert/strict';import{readFileSync,writeFileSync}from'node:fs';import{PGlite}from'@electric-sql/pglite';import{pgcrypto}from'@electric-sql/pglite/contrib/pgcrypto';import{prepareQuoteAcceptanceFixture}from'./helpers/quote-acceptance-fixture.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});let checks=0;const check=(v,m)=>{assert.ok(v,m);checks++;};
try{
 const f=await prepareQuoteAcceptanceFixture(db),defs=JSON.parse(readFileSync('tmp/quote-invoice-current-functions.json','utf8'));
 for(const d of defs)await db.exec(d.definition+';');await db.exec(readFileSync('supabase/proposed-accepted-quote-invoices.sql','utf8'));
 const old=await f.create(11000);await f.offer(old,11001,'a'.repeat(64));await f.value('select public.accept_emailed_fulfillment_quote($1)value',['a'.repeat(64)]);
 await db.exec('reset role');check(Number(await f.value('select count(*)value from app_private.fulfillment_accepted_quote_invoices'))===0,'no automatic enablement or historical invoicing');
 await db.query("insert into app_private.fulfillment_quote_invoice_settings(tenant_id,enabled,enabled_from,approval_reference)values($1,true,'2000-01-01','Fictional owner approval')",[f.supplier]);
 const rates={peptides:0,pharmaceuticals:0,'medical-supplies':700,cosmetics:700,'vitamins-supplements':700};
 await db.query('update app_private.fulfillment_quote_invoice_settings set category_tax_rates=$2 where tenant_id=$1',[f.supplier,JSON.stringify(rates)]);
 for(const bad of [{peptides:-1},{peptides:'0'},{unknown:700},{cosmetics:10001}]){await assert.rejects(()=>db.query('update app_private.fulfillment_quote_invoice_settings set category_tax_rates=$2 where tenant_id=$1',[f.supplier,JSON.stringify(bad)]),e=>e.code==='23514');checks++;}
 await f.service();await f.value('select public.accept_emailed_fulfillment_quote($1)value',['a'.repeat(64)]);await db.exec('reset role');check(Number(await f.value('select count(*)value from app_private.fulfillment_accepted_quote_invoices'))===0,'old accepted test quote is not retrospectively invoiced');
 const q=await f.create(11010,{discount:{kind:'percent',basis_points:1000},shipping:'standard',shipping_extra_cents:500});await f.offer(q,11011,'b'.repeat(64));
 const accept=()=>f.value('select public.accept_emailed_fulfillment_quote($1)value',['b'.repeat(64)]);check((await accept()).newly_accepted,'first acceptance succeeds');check(!(await accept()).newly_accepted,'acceptance retry is idempotent');
 const publicOffer=await f.value('select public.read_emailed_fulfillment_quote($1)value',['b'.repeat(64)]);check(publicOffer.invoice.total_cents===13550&&publicOffer.invoice.payment_status==='unpaid','public accepted invoice freezes the exact discounted shipping total');
 check(publicOffer.invoice.payment_ready===false&&publicOffer.invoice.tax_status==='requires_review','acceptance does not certify tax or payment readiness');
 check(!/invoice_id|tenant_id|actor_user_id|book_id|approved_unit_price|source_code|credential/.test(JSON.stringify(publicOffer)),'emailed projection excludes private invoice and pricing authority');
 await db.exec('reset role');const invoice=(await db.query('select * from app_private.fulfillment_accepted_quote_invoices where quote_id=$1',[q.id])).rows[0];
 check(/^SFI-[0-9]{8}$/.test(invoice.invoice_number),'human-readable eight-digit invoice number');assert.deepEqual(invoice.snapshot,q);checks++;
 check(Number(await f.value('select count(*)value from app_private.fulfillment_accepted_quote_invoices'))===1,'duplicate acceptance creates exactly one invoice');
 await f.actor(f.manager);const staff=await f.value('select public.read_fulfillment_quote_invoice($1,$2)value',[f.supplier,invoice.id]);check(staff.quote.id===q.id&&staff.total_cents===13550,'actual company staff reads the matching invoice');
 assert.deepEqual(staff.category_tax_rates,rates);checks++;
 writeFileSync('tests/fixtures/accepted-quote-invoice-case.json',JSON.stringify({synthetic_only:true,actor:f.manager,invoice:staff,offer:publicOffer},null,2));
 check((await f.value('select public.list_fulfillment_quote_invoices($1)value',[f.supplier])).length===1,'POS list is company-scoped');
 const status=await f.value('select public.read_fulfillment_quote_acceptance($1,$2)value',[f.supplier,q.id]);check(status.invoice.invoice_id===invoice.id,'saved quote exposes its matching invoice');
 await f.actor(f.outsider);await assert.rejects(()=>f.value('select public.read_fulfillment_quote_invoice($1,$2)value',[f.supplier,invoice.id]),e=>e.code==='42501');checks++;
 await f.actor(f.manager);await assert.rejects(()=>f.value('select public.read_fulfillment_quote_invoice($1,$2)value',[f.client,invoice.id]),e=>e.code==='42501');checks++;
 await db.exec('reset role');await assert.rejects(()=>db.exec('delete from app_private.fulfillment_accepted_quote_invoices'),e=>e.code==='42501');checks++;
 // An invoice creation failure cannot leave a committed acceptance without its invoice.
 await db.exec("create function app_private.fictional_invoice_failure()returns trigger language plpgsql as $$begin raise exception 'fictional invoice failure'using errcode='23514';end$$;create trigger fictional_invoice_failure before insert on app_private.fulfillment_accepted_quote_invoices for each row execute function app_private.fictional_invoice_failure()");
 const failed=await f.create(11020);await f.offer(failed,11021,'c'.repeat(64));await assert.rejects(()=>f.value('select public.accept_emailed_fulfillment_quote($1)value',['c'.repeat(64)]),e=>e.code==='23514');checks++;
 await db.exec('reset role');check(Number(await f.value('select count(*)value from app_private.fulfillment_quote_acceptances where quote_id=$1',[failed.id]))===0,'acceptance and invoice roll back together');await db.exec('drop trigger fictional_invoice_failure on app_private.fulfillment_accepted_quote_invoices');
 const revised=await f.create(11030,{replaces_quote_id:q.id});await f.offer(revised,11031,'d'.repeat(64));await f.value('select public.accept_emailed_fulfillment_quote($1)value',['d'.repeat(64)]);await f.actor(f.manager);
 check((await f.value('select public.read_fulfillment_quote_invoice($1,$2)value',[f.supplier,invoice.id])).invoice_status==='superseded','accepted replacement prevents two active invoices for the same quote chain');
 await db.exec('reset role');assert.deepEqual(await f.value('select snapshot value from app_private.fulfillment_accepted_quote_invoices where id=$1',[invoice.id]),q);checks++;
 for(const table of['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number(await f.value('select count(*)value from public.'+table))===0,'no '+table+' writes');
 console.log(JSON.stringify({status:'passed',checks,hosted:false,real_invoices_created:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where,position:e.position}));process.exitCode=1;}finally{await db.close();}
