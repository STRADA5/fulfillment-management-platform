import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {prepareQuoteAcceptanceFixture} from './helpers/quote-acceptance-fixture.mjs';
assert.equal(process.argv.length,2);
const db=new PGlite({extensions:{pgcrypto}});let checks=0;
const check=(value,message)=>{assert.ok(value,message);checks++;};
try{
 const f=await prepareQuoteAcceptanceFixture(db);
 await db.exec(readFileSync('supabase/proposed-accepted-quote-invoices-core.sql','utf8'));
 await db.exec(readFileSync('supabase/proposed-special-offer-invoices.sql','utf8'));
 await db.query("insert into app_private.fulfillment_quote_invoice_settings(tenant_id,enabled,approval_reference,category_tax_rates)values($1,true,'Fictional invoice approval',$2)",[f.supplier,JSON.stringify({peptides:0,pharmaceuticals:0,'medical-supplies':700})]);
 const base={customer_name:'Fictional special customer',customer_email:'special@example.invalid',notes:'Synthetic invoice only',reviewed:true,lines:[{source_index:0,units_per_pack:1,quantity:2}],promotion:{kind:'two_for_one',label:'Two for one'},expected_subtotal_cents:4800,expected_total_cents:2400,named_sheet:f.namedReference};
 async function issue(n,data=base,tenant=f.supplier){await f.actor(f.manager);return f.value('select public.issue_fulfillment_special_invoice($1,$2,1,$3,$4,$5)value',[tenant,f.book,'top_tier',f.id(n),JSON.stringify(data)]);}
 const original=await issue(14000);
 check(original.payment_status==='unpaid'&&original.tax_status==='requires_review'&&!original.payment_ready,'staff invoice does not claim payment or tax approval');
 check(original.generation_source==='staff_special'&&!original.stock_reserved&&!original.payments_changed,'manual source is explicit');
 check(original.quote.lines[0].quantity===2&&original.quote.lines[0].unit_price_cents===2400,'free package remains a physical item in the invoice');
 check(original.subtotal_cents===4800&&original.discount_cents===2400&&original.total_cents===2400,'BOGO bills one and supplies two');
 check(/^SFI-\d{8}$/.test(original.invoice_number),'invoice numbering is shared canonical sequence');
 assert.deepEqual(original.category_tax_rates,{peptides:0,pharmaceuticals:0,'medical-supplies':700});checks++;
 assert.deepEqual(await issue(14000),original);checks++;
 await assert.rejects(()=>f.value('select public.begin_fulfillment_quote_email($1,$2,$3,true,true)value',[f.supplier,original.quote.id,f.id(14003)]),e=>e.code==='23514');checks++;
 await Promise.all(Array.from({length:6},()=>f.value('select public.issue_fulfillment_special_invoice($1,$2,1,$3,$4,$5)value',[f.supplier,f.book,'top_tier',f.id(14000),JSON.stringify(base)])));
 await db.exec('reset role');check(Number(await f.value('select count(*)value from app_private.fulfillment_special_invoices'))===1,'retries produce one invoice');
 for(const table of ['fulfillment_quote_acceptances','fulfillment_accepted_quote_invoices'])check(Number(await f.value('select count(*)value from app_private.'+table))===0,'no fabricated '+table);
 const fixed={...base,lines:[{source_index:0,units_per_pack:1,quantity:1},{source_index:1,units_per_pack:1,quantity:1}],promotion:{kind:'fixed_bundle',label:'Two-product special',bundle_total_cents:5000},expected_subtotal_cents:6800,expected_total_cents:7300,shipping:'standard',shipping_extra_cents:500};
 const bundle=await issue(14001,fixed);
 check(bundle.subtotal_cents===6800&&bundle.discount_cents===1800&&bundle.shipping_cents===2300&&bundle.total_cents===7300,'mixed-product fixed bundle has exact discount and separate shipping');
 const multi=await issue(14002,{...base,lines:[{source_index:0,units_per_pack:1,quantity:4}],expected_subtotal_cents:9600,expected_total_cents:4800});check(multi.quote.lines[0].quantity===4&&multi.total_cents===4800,'multiple BOGO pairs preserve all quantities');
 const invalid=[
  {...base,lines:[{source_index:0,units_per_pack:1,quantity:3}]},
  {...base,lines:[{source_index:0,units_per_pack:1,quantity:1}]},
  {...base,lines:[{source_index:0,units_per_pack:1,quantity:1},{source_index:1,units_per_pack:1,quantity:1}]},
  {...base,lines:[...base.lines,...base.lines]},
  {...base,lines:[{...base.lines[0],unit_price_cents:1}]},
  {...base,lines:[{source_index:999,units_per_pack:1,quantity:2}]},
  {...base,expected_total_cents:1},
  {...base,expected_subtotal_cents:1},
  {...base,reviewed:false},
  {...base,promotion:{kind:'two_for_one',label:'Two for one',bundle_total_cents:1}},
  {...fixed,promotion:{kind:'fixed_bundle',label:'Bad price',bundle_total_cents:7000}},
  {...fixed,promotion:{kind:'fixed_bundle',label:'Zero',bundle_total_cents:0}},
  {...base,promotion:{kind:'invalid',label:'Invalid'}},
  {...base,promotion:{kind:'two_for_one',label:'Bad\nlabel'}},
  {...base,shipping_extra_cents:1},
  {...base,named_sheet:{...f.namedReference,version:1}},
  {...base,stock_reserved:true},
 ];
 for(let i=0;i<invalid.length;i++){await assert.rejects(()=>issue(14100+i,invalid[i]));checks++;}
 await assert.rejects(()=>issue(14000,{...base,customer_name:'Changed customer'}),e=>e.code==='40001');checks++;
 await f.actor(f.outsider);await assert.rejects(()=>f.value('select public.issue_fulfillment_special_invoice($1,$2,1,$3,$4,$5)value',[f.supplier,f.book,'top_tier',f.id(14900),JSON.stringify(base)]),e=>e.code==='42501');checks++;
 await f.actor(f.manager);await assert.rejects(()=>f.value('select public.read_fulfillment_special_invoice($1,$2,null)value',[f.client,original.invoice_id]),e=>e.code==='42501');checks++;
 assert.deepEqual(await f.value('select public.read_fulfillment_special_invoice($1,null,$2)value',[f.supplier,f.id(14000)]),original);checks++;
 check((await f.value('select public.list_fulfillment_special_invoices($1,$2)value',[f.supplier,'Two-product'])).length===1,'full-table search uses promotion label within the authorized company');
 check((await f.value('select public.list_fulfillment_special_invoices($1,$2)value',[f.supplier,'%'])).length===0,'search wildcards are literal');
 await db.exec('reset role');await assert.rejects(()=>db.exec('update app_private.fulfillment_special_invoices set promotion=promotion'),e=>e.code==='42501');checks++;
 await f.actor(f.manager);await assert.rejects(()=>db.exec('select * from app_private.fulfillment_special_invoices'),e=>e.code==='42501');checks++;
 await db.exec('reset role');
 // Failure after the source quote is created must roll the whole issue back.
 await db.exec("create function app_private.fictional_special_failure()returns trigger language plpgsql as $$begin raise exception 'fictional special failure'using errcode='23514';end$$;create trigger fictional_special_failure before insert on app_private.fulfillment_special_invoices for each row execute function app_private.fictional_special_failure()");
 await assert.rejects(()=>issue(14950),e=>e.code==='23514');checks++;
 await db.exec('reset role');check(Number(await f.value('select count(*)value from app_private.fulfillment_client_quotes where request_id=$1',[f.id(14950)]))===0,'failed invoice never leaves a source quote behind');
 for(const table of ['orders','batches','payment_transactions','fulfillment_stock_ledger'])check(Number(await f.value('select count(*)value from public.'+table))===0,'issuing invoices does not write '+table);
 await db.exec('drop trigger fictional_special_failure on app_private.fulfillment_special_invoices');
 // The additional guards must not disable the ordinary emailed-quote path.
 const normal=await f.create(14960);await f.offer(normal,14961,'e'.repeat(64));await f.service();
 await f.value('select public.accept_emailed_fulfillment_quote($1)value',['e'.repeat(64)]);
 await db.exec('reset role');const accepted=await f.value('select id value from app_private.fulfillment_quote_acceptances where quote_id=$1',[normal.id]);
 check(Boolean(await f.value('select app_private.create_accepted_quote_invoice($1,$2)value',[normal.id,accepted])),'ordinary acceptance invoicing still works with special-invoice guards installed');
 writeFileSync('tests/fixtures/special-invoice-case.json',JSON.stringify({synthetic_only:true,actor:f.manager,invoice:original,bundle},null,2));
 console.log(JSON.stringify({status:'passed',checks,hosted:false}));
}catch(e){console.error(JSON.stringify({status:'failed',checks,code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
