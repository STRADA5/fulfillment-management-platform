// Disposable offline PostgreSQL only; never accepts a hosted URL.
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {buildMissingInternalCosts,missingCostRows} from '../../scripts/build-missing-internal-costs.mjs';
assert.equal(process.argv.length,2);
const db=new PGlite(),id=n=>`acf10000-0000-4000-8000-${String(n).padStart(12,'0')}`;let checks=0;
const check=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 await db.exec(`create schema auth;create schema app_private;
 create table auth.users(id uuid primary key,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
 create table public.fulfillment_provider_accounts(id uuid primary key,operator_tenant_id uuid,status text);
 create table public.fulfillment_provider_members(user_id uuid references auth.users(id),provider_id uuid references public.fulfillment_provider_accounts(id),role text,status text);
 create table app_private.fulfillment_pricing_workbooks(owner_tenant_id uuid primary key);
 create table app_private.fulfillment_pricing_cost_rows(id uuid primary key,owner_tenant_id uuid references app_private.fulfillment_pricing_workbooks(owner_tenant_id),source_code text not null,name text not null,specification text not null,source_pack_count integer check(source_pack_count between 1 and 100000),actual_cost_cents integer not null check(actual_cost_cents between 1 and 100000000),version integer not null default 1,source_row integer check(source_row>0),review_notes jsonb not null default '[]',updated_at timestamptz not null default now());
 create table app_private.fulfillment_pricing_cost_events(id uuid primary key default gen_random_uuid(),owner_tenant_id uuid not null,row_id uuid not null references app_private.fulfillment_pricing_cost_rows(id),actor_user_id uuid not null references auth.users(id),request_id uuid not null,payload jsonb not null,result jsonb not null,created_at timestamptz default now(),unique(actor_user_id,request_id));
 insert into auth.users(id,email_confirmed_at)values('${id(2)}',now());insert into public.fulfillment_provider_accounts values('${id(3)}','${id(1)}','active');insert into public.fulfillment_provider_members values('${id(2)}','${id(3)}','provider_manager','active');insert into app_private.fulfillment_pricing_workbooks values('${id(1)}'),('${id(4)}');
 insert into app_private.fulfillment_pricing_cost_rows(id,owner_tenant_id,source_code,name,specification,source_pack_count,actual_cost_cents) values('${id(5)}','${id(4)}','MT1','Other company','Other strength',10,9999);`);
 const sql=buildMissingInternalCosts({owner:id(1),actor:id(2),reference:'Fictional owner confirmed all three kit-of-ten costs.'});
 await db.exec(sql);const saved=(await db.query('select source_code,source_pack_count,actual_cost_cents,source_row from app_private.fulfillment_pricing_cost_rows where owner_tenant_id=$1 order by source_code',[id(1)])).rows;
 check(saved,missingCostRows.map(x=>({source_code:x.code,source_pack_count:10,actual_cost_cents:x.cost,source_row:null})).sort((a,b)=>a.source_code.localeCompare(b.source_code)));
 check((await db.query('select count(*)::integer n from app_private.fulfillment_pricing_cost_events')).rows[0].n,3);
 await db.exec(sql);check((await db.query('select count(*)::integer n from app_private.fulfillment_pricing_cost_events')).rows[0].n,3);
 check((await db.query('select actual_cost_cents from app_private.fulfillment_pricing_cost_rows where id=$1',[id(5)])).rows[0].actual_cost_cents,9999);
 await db.exec("update public.fulfillment_provider_members set status='revoked'");await assert.rejects(()=>db.exec(sql),/missing_internal_cost_authority_changed/);checks++;await db.exec('rollback');
 await db.exec("update public.fulfillment_provider_members set status='active';delete from app_private.fulfillment_pricing_cost_events;delete from app_private.fulfillment_pricing_cost_rows where owner_tenant_id='"+id(1)+"';");
 await db.query('insert into app_private.fulfillment_pricing_cost_rows(id,owner_tenant_id,source_code,name,specification,source_pack_count,actual_cost_cents) values($1,$2,$3,$4,$5,10,7)',[id(9),id(1),'MT1','Conflicting product','Different strength']);
 await assert.rejects(()=>db.exec(sql),/missing_internal_cost_existing_source_changed/);checks++;await db.exec('rollback');check((await db.query('select count(*)::integer n from app_private.fulfillment_pricing_cost_rows where owner_tenant_id=$1',[id(1)])).rows[0].n,1);check((await db.query('select count(*)::integer n from app_private.fulfillment_pricing_cost_events')).rows[0].n,0);
 console.log(JSON.stringify({status:'passed',checks,hosted:false}));
}finally{await db.close();}
