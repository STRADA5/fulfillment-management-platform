import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite({extensions:{pgcrypto}}),id=n=>`facc0000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const[owner,other,provider,userTenant,otherTenant,order,line]=[1,2,3,10,11,20,21].map(id);
let checks=0;const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};const denied=async(fn,code)=>{await assert.rejects(fn,e=>e.code===code);checks++;};
const value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value;
const claim=async(actor)=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor,role:'authenticated'})]);};
const root=()=>db.exec('reset role');
const read=()=>value('select public.read_fulfillment_order_invoice($1,$2) value',[userTenant,order]);
const issue=(source,request=id(40))=>value('select public.issue_fulfillment_order_invoice($1,$2,$3,$4) value',[userTenant,order,JSON.stringify(source),request]);
try{
 for(const file of ['./auth-shim.sql','../migrations/20261015002504_standalone_fulfillment_extraction.sql'])await db.exec(readFileSync(new URL(file,import.meta.url),'utf8'));
 // Only the branding table is needed by this standalone financial projection.
 await db.exec('create table app_private.client_brand_profiles(tenant_id uuid primary key,version integer,details jsonb,logo_id uuid)');
 await db.exec(readFileSync(new URL('../proposed-branded-order-invoices.sql',import.meta.url),'utf8'));
 for(const actor of[owner,other,provider])await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())",[actor,`${actor}@example.test`]);
 for(const tenant of[userTenant,otherTenant])await db.query("insert into public.tenants(id,name,slug,support_email) values($1,'Example client',$2,'desk@example.test')",[tenant,tenant]);
 await db.query("insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by) values($1,$2)",[userTenant,owner]);
 await db.query("insert into public.fulfillment_client_members(client_tenant_id,user_id,role,created_by) values($1,$2,'client_owner',$2)",[userTenant,owner]);
 await db.query("insert into public.orders(id,tenant_id,order_number,status,subtotal_cents,discount_cents,shipping_cents,tax_cents,total_cents,shipping_address) values($1,$2,'EXAMPLE-1','awaiting_payment',2000,100,2400,0,4300,'{\"name\":\"Example buyer\"}')",[order,userTenant]);
 await db.query("insert into public.order_items(id,tenant_id,order_id,product_name,sku,quantity,unit_price_cents,total_cents) values($1,$2,$3,'Example product','EXAMPLE',2,1000,2000)",[line,userTenant,order]);
 await claim(other);await denied(read,'42501');await claim(provider);await denied(read,'42501');
 await claim(owner);const preview=await read();eq(preview.state,'preview');eq(preview.source.total_cents,4300);eq(preview.source.brand.address.line1,'');
 await denied(()=>db.query('select * from app_private.fulfillment_order_invoices'),'42501');
 await denied(()=>issue({...preview.source,total_cents:1}),'40001');
 await root();await db.query("insert into app_private.client_brand_profiles values($1,1,'{\"company_name\":\"Example new brand\"}',null)",[userTenant]);
 await claim(owner);await denied(()=>issue(preview.source),'40001');const current=await read();
 const saved=await issue(current.source);eq(saved.state,'issued');eq(saved.invoice_number,'INV-EXAMPLE-1');eq((await issue(current.source)).invoice_id,saved.invoice_id);eq((await issue(current.source,id(41))).invoice_id,saved.invoice_id);
 await denied(()=>value('select public.issue_fulfillment_order_invoice($1,$2,$3,$4) value',[otherTenant,order,JSON.stringify(current.source),id(40)]),'42501');
 await root();eq(Number(await value('select count(*) value from app_private.fulfillment_order_invoices')),1);eq(Number(await value("select count(*) value from public.fulfillment_access_audit where action='order_invoice_issued'")),1);
 eq(Number(await value('select count(*) value from public.payment_transactions')),0);eq(await value('select payment_status value from public.orders where id=$1',[order]),'pending');
 await denied(()=>db.query("update app_private.fulfillment_order_invoices set invoice_number='changed'"),'42501');
 await db.query("update app_private.client_brand_profiles set details='{\"company_name\":\"Later company name\"}',version=2 where tenant_id=$1",[userTenant]);
 await claim(owner);eq((await read()).source.brand.company_name,'Example new brand');
 await root();await db.query("update public.fulfillment_client_members set status='disabled' where user_id=$1",[owner]);await claim(owner);await denied(read,'42501');await denied(()=>issue(current.source),'42501');
 await root();await db.query("update public.fulfillment_client_members set status='active' where user_id=$1",[owner]);await db.query('update public.order_items set total_cents=1999 where id=$1',[line]);
 // An issued invoice remains its original snapshot even if later order data changes.
 await claim(owner);eq((await read()).source.total_cents,4300);
 await root();eq(await value("select has_table_privilege('authenticated','app_private.fulfillment_order_invoices','SELECT') value"),false);
 console.log(`Order invoices: ${checks} PostgreSQL assertions passed.`);
}finally{await db.close();}
