// Disposable loopback PostgreSQL only; no target URLs or hosted arguments.
import assert from 'node:assert/strict';
import {mkdtemp,rm,realpath,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import EmbeddedPostgres from 'embedded-postgres';
import {seedWarehousePackingFixture} from './helpers/warehouse-packing-fixture.mjs';
import {id} from './helpers/pos-processor-fixture.mjs';
if(process.argv.length!==2)throw Error('This runner accepts no target.');
const root=await mkdtemp(join(tmpdir(),'solseal-inventory-categories-'));assert.equal(dirname(root),resolve(tmpdir()));
const port=await new Promise((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>done(port));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'data'),user:'postgres',password:randomBytes(32).toString('hex'),port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const clients=[];let checks=0,sequence=88000;
const connect=async()=>{const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.push(c);return c;};
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 await cluster.initialise();await cluster.start();const admin=await connect(),seed=await connect(),a=await connect(),b=await connect(),holder=await connect();
 const f=await seedWarehousePackingFixture({exec:sql=>seed.query(sql),query:(sql,args)=>seed.query(sql,args)});
 for(const file of ['proposed-opening-inventory-review.sql','proposed-inventory-categories.sql','proposed-item-tax-quotes.sql'])await admin.query(await readFile(new URL('../'+file,import.meta.url),'utf8'));
 const actor=async c=>{await c.query('set role authenticated');await c.query("select set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.owner,role:'authenticated'})]);};
 const value=async(sql,args=[])=>(await admin.query(sql,args)).rows[0].value,result=p=>p.then(r=>({ok:true,value:r.rows[0].value}),e=>({ok:false,code:e.code,message:e.message}));
 await actor(a);await actor(b);
 const save=(c,category,version,previous,key=id(sequence++),tax='taxable',reference=null)=>result(c.query('select public.save_fulfillment_item_settings($1,$2,$3,$4,$5,$6,$7,$8) value',[f.tenant,f.product,category,tax,reference,version,previous,key]));
 const keys=[id(sequence++),id(sequence++)],attempts=await Promise.all([save(a,'medical-supplies',0,null,keys[0]),save(b,'cosmetics',0,null,keys[1])]);
 eq(attempts.filter(r=>r.ok).length,1);eq(attempts.find(r=>!r.ok).code,'40001');const first=attempts.find(r=>r.ok).value;
 const sameKey=id(sequence++),same=await Promise.all([save(a,'medical-supplies',1,first.category_id,sameKey),save(b,'medical-supplies',1,first.category_id,sameKey)]);
 eq(same[0].ok,true);eq(same[1].value,same[0].value);eq(Number(await value('select count(*) value from app_private.fulfillment_item_settings_events where product_id=$1',[f.product])),2);
 const pid=(await a.query('select pg_backend_pid() pid')).rows[0].pid;
 async function waitBlocked(){for(let n=0;n<100;n++){if((await value('select cardinality(pg_blocking_pids($1)) value',[pid]))>0)return;await new Promise(r=>setTimeout(r,20));}throw Error('Expected operation did not wait for its authoritative row lock');}
 await admin.query('begin');const before=await value("select app_private.calculate_inventory_item_tax($1,'NV',$2,0) value",[f.tenant,JSON.stringify([{product_id:f.product,line_total_cents:1000}])]);eq(before.tax_cents,100);
 const policyChange=save(a,'cosmetics',2,same[0].value.category_id,id(sequence++),'exempt','Synthetic exemption review');await waitBlocked();await admin.query('commit');const changed=await policyChange;eq(changed.ok,true);eq(changed.value.version,3);eq(before.tax_cents,100);
 await holder.query('begin');await holder.query("update public.fulfillment_client_members set status='disabled' where client_tenant_id=$1 and user_id=$2",[f.tenant,f.owner]);
 const deniedSave=save(a,'medical-supplies',3,changed.value.category_id);await waitBlocked();await holder.query('commit');eq((await deniedSave).code,'42501');
 await admin.query("update public.fulfillment_client_members set status='active' where client_tenant_id=$1 and user_id=$2",[f.tenant,f.owner]);
 const line={row_number:1,warehouse:'Georgia',product:'Synthetic count',strength:'',container:'each',packaging:'Singles',reported_quantity:15,lot_text:'',expiry_text:'',notes:''};
 const imported=(await a.query("select public.import_fulfillment_opening_counts($1,'native-categories','Synthetic only',repeat('a',64),$2,$3) value",[f.tenant,JSON.stringify([line]),id(sequence++)])).rows[0].value;
 const assign=(c,category,key)=>result(c.query('select public.set_fulfillment_opening_category($1,$2,1,$3,0,$4) value',[f.tenant,imported.selected_id,category,key]));
 const tagged=await Promise.all([assign(a,'peptides',id(sequence++)),assign(b,'cosmetics',id(sequence++))]);eq(tagged.filter(r=>r.ok).length,1);eq(tagged.find(r=>!r.ok).code,'40001');
 eq(Number(await value('select count(*) value from app_private.fulfillment_opening_category_events')),1);eq(Number(await value('select count(*) value from app_private.fulfillment_opening_count_adjustments')),0);
 eq(await value('select lines value from app_private.fulfillment_opening_counts where id=$1',[imported.selected_id]),[line]);

 await admin.query("insert into app_private.installation_administrators(user_id,status,role,approval_reference)values($1,'active','admin','Synthetic authority race')",[f.owner]);
 await admin.query("update public.fulfillment_client_members set role='viewer' where client_tenant_id=$1 and user_id=$2",[f.tenant,f.owner]);
 await holder.query('begin');await holder.query("update app_private.installation_administrators set status='disabled' where user_id=$1",[f.owner]);
 const revokedInstallation=save(a,'medical-supplies',3,changed.value.category_id);await waitBlocked();await holder.query('commit');eq((await revokedInstallation).code,'42501');
 eq(Number(await value('select count(*) value from app_private.fulfillment_item_settings_events where product_id=$1',[f.product])),3);

 console.log(`Inventory categories concurrency: ${checks} native PostgreSQL checks passed. Competing edits, original retries, tax snapshot locks and revoked authority preserve one update and unchanged counts.`);
}catch(error){console.error(JSON.stringify({message:error.message,code:error.code,where:error.where,stack:error.code?undefined:error.stack},null,2));process.exitCode=1;}finally{
 await Promise.allSettled(clients.map(c=>c.end()));await cluster.stop().catch(()=>{});
 assert.equal(dirname(await realpath(root)),await realpath(tmpdir()));assert.ok(root.startsWith(join(tmpdir(),'solseal-inventory-categories-')));await rm(root,{recursive:true,force:true});
}
