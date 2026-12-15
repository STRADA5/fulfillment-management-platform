import{readFileSync}from'node:fs';
import{prepareQuoteTopTierFixture}from'./quote-top-tier-fixture.mjs';
export async function prepareQuoteAcceptanceFixture(db){
 const f=await prepareQuoteTopTierFixture(db);await db.exec(readFileSync('supabase/proposed-quote-top-tier.sql','utf8'));
 const defs=JSON.parse(readFileSync('tmp/quote-enhancements-current-functions.json','utf8'));await db.exec(defs.find(x=>x.proname==='create_fulfillment_client_quote').definition+';');
 await db.exec('create table app_private.fulfillment_staff_mail_connection(singleton boolean primary key,sender text,credential jsonb,version integer,enabled boolean,verified_at timestamptz)');
 await db.exec(readFileSync('supabase/proposed-client-quote-mail.sql','utf8'));for(const d of JSON.parse(readFileSync('tmp/quote-enhancements-mail-functions.json','utf8')))await db.exec(d.definition+';');
 await db.exec(readFileSync('supabase/proposed-quote-editor-enhancements.sql','utf8'));await db.exec(readFileSync('supabase/proposed-quote-acceptance.sql','utf8'));
 const envelope={version:2,kind:'google_oauth',subject:'fictional-subject',client_id_sha256:'a'.repeat(64),iv:'A'.repeat(16),tag:'A'.repeat(22),ciphertext:'A'.repeat(20)};
 await db.query('insert into app_private.fulfillment_staff_mail_connection values(true,$1,$2,1,true,now())',['sender@example.invalid',JSON.stringify(envelope)]);
 const service=async()=>{await db.exec("reset role;set role service_role;select set_config('request.jwt.claim.role','service_role',false)");};
 const data={customer_name:'Fictional offer',customer_email:'offer@example.invalid',notes:'Synthetic quote only',reviewed:true,lines:[{source_index:0,units_per_pack:6,quantity:1,unit_price_cents:12500}],named_sheet:f.namedReference};
 const create=async(n,extra={})=>{await f.actor(f.manager);return f.value('select public.create_fulfillment_client_quote($1,$2,1,$3,$4,$5)value',[f.supplier,f.book,'top_tier',f.id(n),JSON.stringify({...data,...extra})]);};
 const offer=async(q,n,hash)=>{await f.actor(f.manager);const started=await f.value('select public.begin_fulfillment_quote_email($1,$2,$3,true,true)value',[f.supplier,q.id,f.id(n)]);await service();await f.value('select public.acquire_fulfillment_quote_email($1)value',[started.attempt_id]);const result=await f.value('select public.prepare_fulfillment_quote_offer($1,$2)value',[started.attempt_id,hash]);return{...result,attempt_id:started.attempt_id};};
 return{...f,service,create,offer,data};
}
