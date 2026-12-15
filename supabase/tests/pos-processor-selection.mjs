import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {seedProcessorFixture} from './helpers/pos-processor-fixture.mjs';
import assert from 'node:assert/strict';
const db=new PGlite({extensions:{pgcrypto}}),id=n=>`fadb0000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [owner,outsider,tenant,otherTenant,stripe,square,foreign,product,variant,batch]=[1,2,10,11,20,21,22,30,31,32].map(id);
let checks=0,sequence=1000;const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
const denied=async(fn,code)=>{await assert.rejects(fn,e=>e.code===code);checks++;};
const value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value;
const actor=async user=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:'authenticated'})]);};
const root=()=>db.exec('reset role');
try{
 const {quote,begin}=await seedProcessorFixture(db);
 const firstQuote=await quote(),request=id(sequence++);const chosen=await begin(firstQuote,square,request);
 eq(chosen.provider_id,square);eq(chosen.provider_type,'square');eq((await begin(firstQuote,square,request)).payment_transaction_id,chosen.payment_transaction_id);
 await denied(()=>begin(firstQuote,stripe),'40001');
 const second=await begin(await quote(),stripe);eq(second.provider_id,stripe);
 const third=await quote();await denied(()=>begin(third,foreign),'23514');
 await root();eq(await value('select quantity_available value from public.batches where id=$1',[batch]),18);eq(Number(await value('select count(*) value from public.pos_sales')),2);eq(await value('select is_default value from public.payment_providers where id=$1',[stripe]),true);eq(await value('select is_default value from public.payment_providers where id=$1',[square]),false);
 await db.query("update public.payment_providers set health_status='warning' where id=$1",[square]);await actor(owner);await denied(()=>begin(third,square),'23514');
 await actor(outsider);await denied(()=>begin(third,stripe),'42501');
 await root();await db.query("update public.payment_providers set health_status='healthy',status='disabled' where id=$1",[square]);await actor(owner);await denied(()=>begin(third,square),'23514');
 await root();eq(Number(await value('select count(*) value from public.pos_sales')),2);eq(Number(await value('select count(*) value from public.payment_transactions')),2);
 console.log(`POS processor selection: ${checks} PostgreSQL assertions passed.`);
}finally{await db.close();}
