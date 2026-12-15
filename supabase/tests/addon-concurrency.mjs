// Genuine local PostgreSQL overlap checks. No URL, credential or hosted target is accepted.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {randomBytes} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,dirname,resolve,basename} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
assert.equal(process.argv.length,2);
const root=await mkdtemp(join(tmpdir(),'solseal-addon-pg-'));assert.equal(dirname(root),resolve(tmpdir()));
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const id=n=>`facf0000-0000-4000-8000-${String(n).padStart(12,'0')}`,owner=id(1),tenant=id(10),order=id(20),secondOrder=id(22);
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();return c;};
const query=async(sql,args=[])=>{const c=await connect();try{return await c.query(sql,args);}finally{await c.end();}};
const actor=async c=>{await c.query('set role authenticated');await c.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:owner,role:'authenticated'})]);};
let checks=0;const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
const waitLock=async(application)=>{for(let i=0;i<200;i++){const r=await query("select 1 from pg_stat_activity where application_name=$1 and wait_event_type='Lock'",[application]);if(r.rows.length)return;await delay(20);}throw Error('Contender never reached the held database lock.');};
try{
 await cluster.initialise();await cluster.start();
 for(const file of['auth-shim.sql','../migrations/20261015002504_standalone_fulfillment_extraction.sql'])await query(await readFile(new URL(file,import.meta.url),'utf8'));
 await query('create table app_private.client_brand_profiles(tenant_id uuid primary key,version integer,details jsonb,logo_id uuid)');
 for(const file of['../proposed-branded-order-invoices.sql','../proposed-opening-inventory-review.sql'])await query(await readFile(new URL(file,import.meta.url),'utf8'));
 await query("insert into auth.users(id,email,email_confirmed_at) values($1,'owner@example.test',now())",[owner]);
 await query("insert into public.tenants(id,name,slug,support_email) values($1,'Synthetic invoice company','synthetic-invoice-company','desk@example.test')",[tenant]);
 await query('insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by) values($1,$2)',[tenant,owner]);
 await query("insert into public.fulfillment_client_members(client_tenant_id,user_id,role,created_by) values($1,$2,'client_owner',$2)",[tenant,owner]);
 for(const[o,n]of[[order,'EXAMPLE-1'],[secondOrder,'EXAMPLE-2']]){await query("insert into public.orders(id,tenant_id,order_number,subtotal_cents,total_cents) values($1,$2,$3,1000,1000)",[o,tenant,n]);await query("insert into public.order_items(tenant_id,order_id,product_name,quantity,unit_price_cents,total_cents) values($1,$2,'Synthetic item',1,1000,1000)",[tenant,o]);}
 const reader=await connect();await actor(reader);const source=(await reader.query('select public.read_fulfillment_order_invoice($1,$2) value',[tenant,order])).rows[0].value.source;const secondSource=(await reader.query('select public.read_fulfillment_order_invoice($1,$2) value',[tenant,secondOrder])).rows[0].value.source;await reader.end();
 const first=await connect(),second=await connect();await first.query('begin');await first.query('select 1 from public.orders where id=$1 for update',[order]);await actor(first);await actor(second);await second.query("set application_name='addon-invoice-contender'");
 const pending=second.query('select public.issue_fulfillment_order_invoice($1,$2,$3,$4) value',[tenant,order,JSON.stringify(source),id(40)]);await waitLock('addon-invoice-contender');checks++;
 const issued=(await first.query('select public.issue_fulfillment_order_invoice($1,$2,$3,$4) value',[tenant,order,JSON.stringify(source),id(41)])).rows[0].value;await first.query('commit');eq((await pending).rows[0].value.invoice_id,issued.invoice_id);await first.end();await second.end();
 eq(Number((await query('select count(*) n from app_private.fulfillment_order_invoices')).rows[0].n),1);
 const rows=[{row_number:1,warehouse:'Synthetic warehouse',product:'Synthetic product',strength:'Unconfirmed',container:'Unconfirmed',packaging:'Count unit unconfirmed',reported_quantity:9,lot_text:'Not recorded',expiry_text:'Not recorded',notes:'Fictional test only.'}];
 const creator=await connect();await actor(creator);const imported=(await creator.query('select public.import_fulfillment_opening_counts($1,$2,$3,$4,$5,$6) value',[tenant,'synthetic-source','Synthetic source','a'.repeat(64),JSON.stringify(rows),id(50)])).rows[0].value.selected_id;await creator.end();
 const holder=await connect();await holder.query('begin');await holder.query("select pg_advisory_xact_lock(hashtextextended('opening-count-line:'||$1||':1',0))",[imported]);
 const a=await connect(),b=await connect();await actor(a);await actor(b);await a.query("set application_name='addon-count-a'");await b.query("set application_name='addon-count-b'");
 const runs=[a,b].map((c,n)=>c.query('select public.adjust_fulfillment_opening_count($1,$2,1,0,$3,$4,$5) value',[tenant,imported,7+n,'Concurrent count review',id(60+n)]).then(r=>({ok:true,value:r.rows[0].value}),e=>({ok:false,code:e.code})));
 await waitLock('addon-count-a');await waitLock('addon-count-b');checks++;await holder.query('commit');const outcomes=await Promise.all(runs);eq(outcomes.filter(r=>r.ok).length,1);eq(outcomes.find(r=>!r.ok).code,'40001');await Promise.all([holder.end(),a.end(),b.end()]);
 eq(Number((await query('select count(*) n from app_private.fulfillment_opening_count_adjustments')).rows[0].n),1);
 // A suspended member cannot finish issuing after waiting on the membership lock.
 const revoke=await connect();await revoke.query('begin');await revoke.query("update public.fulfillment_client_members set status='disabled' where client_tenant_id=$1 and user_id=$2",[tenant,owner]);
 const blocked=await connect();await actor(blocked);await blocked.query("set application_name='addon-revoked-issuer'");const suspended=blocked.query('select public.issue_fulfillment_order_invoice($1,$2,$3,$4) value',[tenant,secondOrder,JSON.stringify(secondSource),id(70)]).then(()=>({ok:true}),e=>({ok:false,code:e.code}));
 await waitLock('addon-revoked-issuer');checks++;await revoke.query('commit');eq(await suspended,{ok:false,code:'42501'});await Promise.all([revoke.end(),blocked.end()]);
 eq(Number((await query('select count(*) n from app_private.fulfillment_order_invoices')).rows[0].n),1);eq(Number((await query('select count(*) n from public.payment_transactions')).rows[0].n),0);eq(Number((await query('select count(*) n from public.fulfillment_stock_ledger')).rows[0].n),0);
 console.log(`Add-on native concurrency: ${checks} assertions passed with observed lock overlap.`);
}finally{await cluster.stop().catch(()=>{});assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('solseal-addon-pg-'));await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:300});}
