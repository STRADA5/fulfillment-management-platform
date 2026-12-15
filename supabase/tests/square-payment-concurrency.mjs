// Ephemeral local PostgreSQL only. Tests genuine competing checkout and financial writes.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {randomBytes} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {seedProcessorFixture,id} from './helpers/pos-processor-fixture.mjs';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
const oauth=loadProduction('lib/integrations/square-oauth-core.ts');
assert.equal(process.argv.length,2);
const root=await mkdtemp(join(tmpdir(),'solseal-square-pg-'));assert.equal(dirname(root),resolve(tmpdir()));
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
let checks=0;const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 await cluster.initialise();await cluster.start();
 const admin=await connect(),seed=await connect();const f=await seedProcessorFixture({exec:s=>seed.query(s),query:(s,a)=>seed.query(s,a)});
 const query=(sql,args=[])=>admin.query(sql,args);
 const actor=async c=>{await c.query('set role authenticated');await c.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.owner,role:'authenticated'})]);await c.query("select set_config('request.jwt.claim.role','authenticated',false)");};
 const service=async c=>{await c.query('set role service_role');await c.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");await c.query("select set_config('request.jwt.claim.role','service_role',false)");};
 const wait=async name=>{for(let n=0;n<200;n++){if((await query("select 1 from pg_stat_activity where application_name=$1 and wait_event_type='Lock'",[name])).rows.length){checks++;return;}await delay(20);}throw Error('Expected competing transaction did not wait on a real lock.');};
 const quote=await f.quote(),holder=await connect();await holder.query('begin');await holder.query('select app_private.lock_payment_oauth_v2($1)',[f.tenant]);
 const a=await connect(),b=await connect();await actor(a);await actor(b);await a.query("set application_name='square-choice-a'");await b.query("set application_name='square-choice-b'");
 const choices=[a,b].map((c,n)=>c.query("select public.begin_pos_online_sale($1,1,$2,'buyer@example.test',$3) value",[quote,n?f.stripe:f.square,id(500+n)]).then(r=>({ok:true,value:r.rows[0].value}),e=>({ok:false,code:e.code})));
 await wait('square-choice-a');await wait('square-choice-b');await holder.query('commit');const results=await Promise.all(choices);
 eq(results.filter(r=>r.ok).length,1);eq(results.find(r=>!r.ok).code,'40001');eq(Number((await query('select count(*) n from public.pos_sales')).rows[0].n),1);eq((await query('select quantity_available n from public.batches where id=$1',[f.batch])).rows[0].n,19);
 // Revocation wins while checkout waits; re-read provider state under the existing OAuth locks.
 const second=await f.quote();await holder.query('begin');await holder.query("update public.payment_providers set status='disabled' where id=$1",[f.square]);
 const contender=await connect();await actor(contender);await contender.query("set application_name='square-revoked-choice'");const revoked=contender.query("select public.begin_pos_online_sale($1,1,$2,'buyer@example.test',$3)",[second,f.square,id(510)]).then(()=>({ok:true}),e=>({ok:false,code:e.code}));
 await wait('square-revoked-choice');await holder.query('commit');eq(await revoked,{ok:false,code:'23514'});eq(Number((await query('select count(*) n from public.pos_sales')).rows[0].n),1);
 await query(await readFile(new URL('../proposed-square-financial-reconciliation.sql',import.meta.url),'utf8'));
 const order=id(600),tx=id(601);await query("insert into public.orders(id,tenant_id,order_number,status,payment_status,subtotal_cents,total_cents) values($1,$2,'EXAMPLE-SQUARE','paid','paid',1000,1000)",[order,f.tenant]);
 await query("insert into public.payment_transactions(id,tenant_id,order_id,provider_id,provider_type,external_id,status,amount_cents) values($1,$2,$3,$4,'square','EXAMPLE_ORDER','paid',1000)",[tx,f.tenant,order,f.square]);
 const evidence={tenant_id:f.tenant,provider_id:f.square,provider_account_id:f.square,order_id:order,transaction_id:tx,external_order_id:'EXAMPLE_ORDER',payment_id:'PAYMENT',location_id:'LOCATION',amount_cents:1000,currency:'USD',event_id:'EXAMPLE_EVENT',event_type:'refund.updated',event_created_at:'2026-11-19T12:00:00Z',verified_payload_sha256:'a'.repeat(64),kind:'refund',object_id:'REFUND',object_state:'COMPLETED',object_amount_cents:200,cumulative_refunded_cents:200};
 for(const c of[a,b]){await c.query('reset role');await c.query('set role service_role');await c.query("select set_config('request.jwt.claim.role','service_role',false)");await c.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");}
 await holder.query('begin');await holder.query('select 1 from public.orders where id=$1 for update',[order]);
 const financial=[a,b].map(c=>c.query('select public.process_square_financial_event($1) value',[JSON.stringify(evidence)]));await wait('square-choice-a');await wait('square-choice-b');await holder.query('commit');
 eq((await Promise.all(financial)).map(r=>r.rows[0].value.reason).sort(),['already-processed','recorded-review-required']);
 eq(Number((await query('select count(*) n from app_private.square_financial_events')).rows[0].n),1);eq(Number((await query("select count(*) n from public.order_payment_review_holds where hold_reason='square_financial_review'")).rows[0].n),1);
 const updates=[{...evidence,event_id:'NEW_EVENT',cumulative_refunded_cents:1000},{...evidence,event_id:'OLD_EVENT',cumulative_refunded_cents:200}];await Promise.all([a,b].map((c,n)=>c.query('select public.process_square_financial_event($1)',[JSON.stringify(updates[n])])));
 eq((await query('select refunded_amount_cents n from public.payment_transactions where id=$1',[tx])).rows[0].n,1000);eq((await query('select compliance_hold n from public.orders where id=$1',[order])).rows[0].n,true);
 await query(await readFile(new URL('../proposed-square-oauth-storage.sql',import.meta.url),'utf8'));
 const prepare=async(hash,request)=>(await seed.query("select public.prepare_square_oauth_flow($1,'test','EXAMPLE_APP',$2,$3) value",[f.tenant,hash,request])).rows[0].value;
 const flow=await prepare('a'.repeat(64),id(700));await holder.query('reset role');await holder.query('begin');await holder.query('select 1 from app_private.square_oauth_flows where id=$1 for update',[flow.flow_id]);await actor(a);await actor(b);
 const claims=[a,b].map(c=>c.query("select public.claim_square_oauth_flow($1,'test','EXAMPLE_APP',false) value",['a'.repeat(64)]).then(r=>({ok:true,value:r.rows[0].value}),e=>({ok:false,code:e.code})));
 await wait('square-choice-a');await wait('square-choice-b');await holder.query('commit');const claimed=await Promise.all(claims);eq(claimed.filter(r=>r.ok).length,1);eq(claimed.find(r=>!r.ok).code,'40001');
 const winner=claimed.find(r=>r.ok).value,ring={activeKeyId:'test-key',keys:new Map([['test-key',randomBytes(32)]])},merchant='OAUTH_MERCHANT';
 const tokens={accessToken:'synthetic-access',refreshToken:'synthetic-refresh',merchantId:merchant,expiresAt:new Date(Date.now()+86400000).toISOString(),scopes:[...oauth.squareCheckoutScopes]};
 const box=provider=>oauth.sealSquareTokens(tokens,{tenantId:f.tenant,providerId:provider,environment:'test',applicationId:'EXAMPLE_APP',merchantId:merchant},ring);
 const complete=(c,flow,claim)=>c.query('select public.complete_square_oauth_flow($1,$2,$3,$4,$5,$6) value',[flow.flow_id,claim.claim_id,merchant,tokens.expiresAt,tokens.scopes,JSON.stringify(box(flow.provider_id))]);
 const merchantLock="select pg_advisory_xact_lock(hashtextextended('square-oauth-revocation:test:EXAMPLE_APP:OAUTH_MERCHANT',0))";
 await holder.query('begin');await holder.query(merchantLock);await service(a);
 const completing=complete(a,flow,winner).then(()=>({ok:true}),e=>({ok:false,code:e.code}));await wait('square-choice-a');await service(holder);
 const eventAt=(await query('select clock_timestamp() value')).rows[0].value;
 eq((await holder.query("select public.record_square_oauth_revocation('test','EXAMPLE_APP',$1,'EARLY_OAUTH_REVOKE',$2,$3) value",[merchant,eventAt,'a'.repeat(64)])).rows[0].value.reason,'recorded-unmatched');await holder.query('commit');eq(await completing,{ok:false,code:'40001'});
 eq(Number((await query('select count(*) n from app_private.square_oauth_connections')).rows[0].n),0);
 // If completion wins first, the waiting revocation must see and disable that new connection.
 const fresh=await prepare('b'.repeat(64),id(701)),freshClaim=(await seed.query("select public.claim_square_oauth_flow($1,'test','EXAMPLE_APP',false) value",['b'.repeat(64)])).rows[0].value;
 await holder.query('reset role');await holder.query('begin');await holder.query(merchantLock);await service(b);const lateAt=(await query('select clock_timestamp() value')).rows[0].value;
 const revoking=b.query("select public.record_square_oauth_revocation('test','EXAMPLE_APP',$1,'LATE_OAUTH_REVOKE',$2,$3) value",[merchant,lateAt,'b'.repeat(64)]);await wait('square-choice-b');await service(holder);await complete(holder,fresh,freshClaim);await holder.query('commit');eq((await revoking).rows[0].value.reason,'recorded-revoked');
 eq((await query('select status value from app_private.square_oauth_connections where provider_id=$1',[fresh.provider_id])).rows[0].value,'revoked');
 // An explicit new authorization can restore pending review, then refresh claims serialize.
 const renewed=await prepare('c'.repeat(64),id(702)),renewedClaim=(await seed.query("select public.claim_square_oauth_flow($1,'test','EXAMPLE_APP',false) value",['c'.repeat(64)])).rows[0].value;
 await service(a);await complete(a,renewed,renewedClaim);const version=(await query('select version value from app_private.square_oauth_connections where provider_id=$1',[renewed.provider_id])).rows[0].value;
 await holder.query('reset role');await holder.query('begin');await holder.query('select 1 from app_private.square_oauth_connections where provider_id=$1 for update',[renewed.provider_id]);await service(a);await service(b);
 const leases=[a,b].map(c=>c.query('select public.claim_square_oauth_refresh($1,$2) value',[renewed.provider_id,version]));await wait('square-choice-a');await wait('square-choice-b');await holder.query('commit');eq((await Promise.all(leases)).map(r=>r.rows[0].value.status).sort(),['busy','claimed']);
 eq(Number((await query('select count(*) n from public.payment_providers')).rows[0].n),3);
 console.log(`Square payment concurrency: ${checks} native PostgreSQL assertions passed.`);
}finally{
 await Promise.allSettled(clients.map(c=>c.end()));await cluster.stop().catch(()=>{});
 assert.equal(dirname(root),resolve(tmpdir()));assert.ok(root.startsWith(join(tmpdir(),'solseal-square-pg-')));await rm(root,{recursive:true,force:true});
}
