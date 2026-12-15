// Disposable local PostgreSQL only. No connection strings or targets accepted.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {randomBytes} from 'node:crypto';
import {mkdtemp,lstat,realpath,rm,writeFile} from 'node:fs/promises';
import {join,dirname,basename,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:net';
import {prepareSharedPosFixture} from './helpers/shared-pos-fixture.mjs';
import {gracefulStopOwnedPostgres} from './helpers/owned-postgres-lifecycle.mjs';
import {sharedPosSqlHashes} from '../../scripts/shared-pos-sql-scope.mjs';
assert.equal(process.argv.length,2);
const root=await mkdtemp(join(tmpdir(),'strada-mixed-order-test-shared-pos-'));
async function checkRoot(){assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('strada-mixed-order-test-shared-pos-'));assert.equal((await lstat(root)).isSymbolicLink(),false);assert.equal(await realpath(root),join(await realpath(tmpdir()),basename(root)));}
await checkRoot();
const socket=createServer();await new Promise(done=>socket.listen(0,'127.0.0.1',done));const port=socket.address().port;await new Promise(done=>socket.close(done));
const cluster=new EmbeddedPostgres({databaseDir:join(root,'pgdata'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=15000'],onLog:()=>{},onError:()=>{}});
const connections=[];let started=false,checks=0,cleanup=false;
try{
 await cluster.initialise();await cluster.start();started=true;
 const a=cluster.getPgClient('postgres','127.0.0.1'),b=cluster.getPgClient('postgres','127.0.0.1');await a.connect();connections.push(a);await b.connect();connections.push(b);
 await a.query('create extension pgcrypto');
 const db={exec:s=>a.query(s),query:(...args)=>a.query(...args)},f=await prepareSharedPosFixture(db,{internalCost:true});
 const actor=async c=>{await c.query('reset role');await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.clientOwner,role:'authenticated'})]);await c.query("set lock_timeout='250ms'");};
 await actor(a);await actor(b);
 const call=async(c,name,args)=>{assert.ok(['read_shared_pos_catalog','review_shared_pos_sale','issue_shared_pos_sale'].includes(name));const slots=args.map((_,i)=>'$'+(i+1)).join(',');return(await c.query(`select public.${name}(${slots})value`,args.map(x=>x&&typeof x==='object'?JSON.stringify(x):x))).rows[0].value;};
 const catalog=await call(a,'read_shared_pos_catalog',[f.client]);
 const input={book_id:catalog.setup.book_id,binding_version:catalog.setup.binding_version,price_mode:'tier_2',customer_name:'Fictional concurrent customer',customer_email:null,reviewed:true,lines:[{source_index:0,units_per_pack:12,quantity:1,backorder:false}]};
 const review=await call(a,'review_shared_pos_sale',[f.client,input]);
 await a.query('begin');await call(a,'issue_shared_pos_sale',[f.client,f.id(23000),review]);
 await assert.rejects(()=>call(b,'issue_shared_pos_sale',[f.client,f.id(23001),review]),e=>e.code==='40001');checks++;
 await a.query('rollback');
 const winner=await call(b,'issue_shared_pos_sale',[f.client,f.id(23001),review]);assert.equal(winner.holds.length,1);checks++;
 assert.deepEqual(await call(a,'issue_shared_pos_sale',[f.client,f.id(23001),review]),winner);checks++;
 const presale=await call(a,'review_shared_pos_sale',[f.client,{...input,lines:[{...input.lines[0],backorder:true}]}]);
 await a.query('begin');const pending=await call(a,'issue_shared_pos_sale',[f.client,f.id(23002),presale]);
 await assert.rejects(()=>call(b,'issue_shared_pos_sale',[f.client,f.id(23002),presale]),e=>e.code==='40001');checks++;
 await a.query('commit');assert.deepEqual(await call(b,'issue_shared_pos_sale',[f.client,f.id(23002),presale]),pending);checks++;
 await a.query('reset role');const value=async(q,args=[])=>(await a.query(q,args)).rows[0].value;
 assert.equal(Number(await value('select count(*)value from app_private.shared_pos_sales')),2);checks++;
 assert.equal(Number(await value('select count(*)value from app_private.shared_pos_sale_holds')),1);checks++;
 assert.equal(Number(await value('select quantity_on_hand value from public.fulfillment_stock_balances where batch_id=$1',[f.receipt.batch_id])),2);checks++;
 assert.equal(Number(await value('select count(*)value from public.payment_transactions')),0);checks++;
 assert.equal(Number(await value('select count(*)value from public.orders where tenant_id=$1',[f.supplier])),0);checks++;
 console.log(JSON.stringify({status:'passed',checks,hosted:false,concurrent_sessions:2}));
}finally{
 for(const c of connections){await c.query('rollback').catch(()=>{});await c.end().catch(()=>{});}
 if(started)await gracefulStopOwnedPostgres(cluster,root);else await cluster.stop().catch(()=>{});
 await checkRoot();await rm(root,{recursive:true,force:true});cleanup=true;
 await writeFile('tmp/shared-pos-concurrency-proof.json',JSON.stringify({status:checks===10?'passed':'failed',checks,synthetic_only:true,concurrent_sessions:2,cleanup_complete:cleanup,sql:sharedPosSqlHashes()},null,2));
}
