import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite({extensions:{pgcrypto}}),id=n=>`fade0000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const[tenant,provider,order,tx,user]=[1,2,4,3,5].map(id);let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;},denied=async(fn,code)=>{await assert.rejects(fn,e=>e.code===code);checks++;};
const value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value;
const call=e=>value('select public.process_square_financial_event($1) value',[JSON.stringify(e)]);
const role=async r=>{await db.exec(`set role ${r}`);await db.query("select set_config('request.jwt.claim.role',$1,false)",[r]);await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:r})]);};
const evidence={tenant_id:tenant,provider_id:provider,provider_account_id:'EXAMPLE_MERCHANT',order_id:order,transaction_id:tx,external_order_id:'SQUARE_ORDER',payment_id:'PAYMENT',location_id:'LOCATION',amount_cents:1000,currency:'USD',event_id:'EVENT_1',event_type:'refund.updated',event_created_at:'2026-11-19T12:00:00Z',verified_payload_sha256:'a'.repeat(64),kind:'refund',object_id:'REFUND_1',object_state:'COMPLETED',object_amount_cents:200,cumulative_refunded_cents:200};
try{
 for(const file of['auth-shim.sql','../migrations/20261015002504_standalone_fulfillment_extraction.sql','../proposed-square-financial-reconciliation.sql'])await db.exec(readFileSync(new URL(file,import.meta.url),'utf8'));
 await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'owner@example.test',now())",[user]);await db.query("insert into public.tenants(id,name,slug,support_email) values($1,'Synthetic Square client','synthetic-square-client','desk@example.test')",[tenant]);
 await db.query("insert into public.payment_providers(id,tenant_id,provider_type,display_name,status,external_account_id,environment,onboarding_status,health_status) values($1,$2,'square','Synthetic Square','active','EXAMPLE_MERCHANT','test','connected','healthy')",[provider,tenant]);
 await db.query("insert into public.orders(id,tenant_id,order_number,status,payment_status,subtotal_cents,total_cents) values($1,$2,'SQUARE-EXAMPLE-1','paid','paid',1000,1000)",[order,tenant]);
 await db.query("insert into public.payment_transactions(id,tenant_id,order_id,provider_id,provider_type,external_id,status,amount_cents) values($1,$2,$3,$4,'square','SQUARE_ORDER','paid',1000)",[tx,tenant,order,provider]);
 await role('authenticated');await denied(()=>call(evidence),'42501');await role('service_role');
 await denied(()=>call({...evidence,object_state:null}),'22023');await denied(()=>call({...evidence,provider_account_id:'OTHER'}),'23514');
 eq((await call(evidence)).reason,'recorded-review-required');eq((await call(evidence)).reason,'already-processed');await denied(()=>call({...evidence,verified_payload_sha256:'b'.repeat(64)}),'23514');
 await db.exec('reset role');eq(await value('select refunded_amount_cents value from public.payment_transactions where id=$1',[tx]),200);eq(await value('select compliance_hold value from public.orders where id=$1',[order]),true);eq(await value('select payment_status value from public.orders where id=$1',[order]),'paid');eq(Number(await value('select count(*) value from public.order_payment_review_holds')),1);
 await role('service_role');await call({...evidence,event_id:'EVENT_2',cumulative_refunded_cents:1000,object_amount_cents:800});await call({...evidence,event_id:'OLDER_EVENT',cumulative_refunded_cents:100});
 await db.exec('reset role');eq(await value('select refunded_amount_cents value from public.payment_transactions where id=$1',[tx]),1000);eq(await value('select payment_status value from public.orders where id=$1',[order]),'refunded');eq(Number(await value('select count(*) value from public.order_payment_review_holds')),1);
 await role('service_role');await denied(()=>call({...evidence,event_id:'OTHER_PAYMENT',payment_id:'DIFFERENT'}),'23514');await call({...evidence,event_id:'DISPUTE_WON',event_type:'dispute.state.updated',kind:'dispute',object_id:'DISPUTE_1',object_state:'WON',cumulative_refunded_cents:1000});
 await db.exec('reset role');eq(await value('select compliance_hold value from public.orders where id=$1',[order]),true);eq(Number(await value('select count(*) value from app_private.square_financial_events')),4);eq(Number(await value('select count(*) value from public.fulfillment_stock_ledger')),0);
 await denied(()=>db.query("delete from app_private.square_financial_events"),'42501');eq(await value("select has_table_privilege('authenticated','app_private.square_financial_events','SELECT') value"),false);
 console.log(`Square financial reconciliation: ${checks} PostgreSQL assertions passed.`);
}finally{await db.close();}
