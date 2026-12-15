import {readFileSync} from 'node:fs';
export const id=n=>`fadb0000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export async function seedProcessorFixture(db){
 const [owner,outsider,tenant,otherTenant,stripe,square,foreign,product,variant,batch]=[1,2,10,11,20,21,22,30,31,32].map(id);
 let sequence=100;
 const value=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value;
 const actor=async user=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:'authenticated'})]);};
 for(const file of ['auth-shim.sql','../migrations/20261015002504_standalone_fulfillment_extraction.sql','../proposed-pos-processor-selection.sql'])await db.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 for(const user of[owner,outsider])await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())",[user,`${user}@example.test`]);
 for(const t of[tenant,otherTenant])await db.query("insert into public.tenants(id,name,slug,support_email,sales_tax_enabled,sales_tax_rate_millionths) values($1,'Synthetic company',$2,'desk@example.test',true,100000)",[t,t]);
 await db.query("insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) values($1,'standard',$2,'synthetic-only')",[tenant,owner]);
 await db.query('insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by) values($1,$2)',[tenant,owner]);
 await db.query("insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by) values($1,$2,$3,'client_owner',$3)",[id(40),tenant,owner]);
 for(const[p,t,type,defaulted]of[[stripe,tenant,'stripe_connect',true],[square,tenant,'square',false],[foreign,otherTenant,'square',false]])await db.query("insert into public.payment_providers(id,tenant_id,provider_type,display_name,status,external_account_id,environment,onboarding_status,health_status,is_default) values($1,$2,$3,'Synthetic processor','active',$5,'test','connected','healthy',$4)",[p,t,type,defaulted,p]);
 await db.query("insert into public.products(id,tenant_id,name,slug,classification,status) values($1,$2,'Synthetic product','synthetic-product','supplement','active')",[product,tenant]);
 await db.query("insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents,status) values($1,$2,$3,'SYNTHETIC','Default',1000,'active')",[variant,tenant,product]);
 await db.query("insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available) values($1,$2,$3,$4,'SYNTHETIC','available',20,20)",[batch,tenant,product,variant]);
 await actor(owner);
 const location=(await value("select public.create_fulfillment_location('client',null,$1,'store','STORE','Synthetic store','America/Chicago',$2,$3) value",[tenant,JSON.stringify({name:'Synthetic store',line1:'10 Example St',city:'Reno',region:'NV',postal_code:'89501',country_code:'US'}),id(sequence++)])).location_id;
 await value('select public.initialize_fulfillment_batch_stock($1,null,$2,$3,$4) value',[tenant,location,batch,id(sequence++)]);
 await value("select public.configure_pos_tax_coverage($1,'NV','active',null,$2) value",[tenant,id(sequence++)]);
 const register=(await value("select public.create_pos_register($1,$2,'REG','Synthetic register',false,$3) value",[tenant,location,id(sequence++)])).register_id;
 await value("select public.assign_pos_register($1,$2,'manager','active',null,$3) value",[register,id(40),id(sequence++)]);
 const quote=async()=> (await value("select public.pos_quote_v3($1,$2,$3,'local_handover','US','NV',$4,0,$6,null,$5) value",[tenant,register,location,JSON.stringify([{variant_id:variant,batch_id:batch,quantity:1}]),id(sequence++),JSON.stringify({name:'Synthetic buyer'})])).quote_id;
 const begin=(q,p,request=id(sequence++))=>value("select public.begin_pos_online_sale($1,1,$2,'buyer@example.test',$3) value",[q,p,request]);

 return{owner,outsider,tenant,otherTenant,stripe,square,foreign,product,variant,batch,location,register,quote,begin};
}
