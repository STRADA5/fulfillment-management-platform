-- Local candidate: one company-scoped customer identity across sales channels.
-- Uses canonical customers/orders. Does not create auth users or payment events.
begin;
create table app_private.fulfillment_customer_identifiers(
 tenant_id uuid not null, kind text not null check(kind in('email','phone')),
 value text not null check(length(value) between 1 and 254), customer_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 primary key(tenant_id,kind,value),
 foreign key(customer_id,tenant_id) references public.customers(id,tenant_id)
);
alter table app_private.fulfillment_customer_identifiers enable row level security;
revoke all on app_private.fulfillment_customer_identifiers from public,anon,authenticated,service_role;
create trigger immutable_customer_identifier before update or delete on app_private.fulfillment_customer_identifiers
 for each row execute function app_private.reject_fulfillment_immutable_change();
create index fulfillment_customer_identity_customer_idx on app_private.fulfillment_customer_identifiers(tenant_id,customer_id);

create function app_private.require_fulfillment_customer_access(p_tenant uuid,p_write boolean default false) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();begin
 if p_tenant is null or not(
  app_private.has_fulfillment_client_capability(actor,p_tenant,'client.pos.manage')
  or app_private.has_fulfillment_client_capability(actor,p_tenant,'client.pos.checkout')
  or app_private.has_fulfillment_client_capability(actor,p_tenant,'client.orders.create')
  or (not p_write and app_private.has_fulfillment_client_capability(actor,p_tenant,'client.orders.read'))
 ) then raise exception 'customer_access_required' using errcode='42501';end if;
 return actor;
end$$;
revoke all on function app_private.require_fulfillment_customer_access(uuid,boolean) from public,anon,authenticated,service_role;

create function app_private.fulfillment_customer_card(p_tenant uuid,p_customer uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('tenant_id',c.tenant_id,'customer_id',c.id,
  'name',nullif(btrim(concat_ws(' ',c.first_name,c.last_name)),''),'email',c.email,'phone',c.phone,
  'updated_at',c.updated_at,'status',c.status,
  'address',(select jsonb_build_object('line1',a.line1,'line2',a.line2,'city',a.city,'region',a.region,'postal_code',a.postal_code,'country',a.country)
   from public.customer_addresses a where a.tenant_id=c.tenant_id and a.customer_id=c.id and a.kind='shipping' and a.deleted_at is null order by a.updated_at desc,a.id limit 1))
 from public.customers c where c.tenant_id=p_tenant and c.id=p_customer;
$$;
revoke all on function app_private.fulfillment_customer_card(uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.resolve_fulfillment_sale_customer(p_tenant uuid,p_snapshot jsonb,p_selected uuid default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare email_value text; phone_value text; name_value text; ids uuid[]; selected public.customers; identity record; addr jsonb;
begin
 if p_tenant is null or p_snapshot is null or jsonb_typeof(p_snapshot)<>'object' or pg_column_size(p_snapshot)>8192
  or exists(select 1 from jsonb_each(p_snapshot) e where e.key not in('name','email','phone','address')
   or (e.key<>'address' and jsonb_typeof(e.value) not in('string','null')))
  or exists(select 1 from jsonb_each(p_snapshot) e where e.key<>'address' and (length(e.value#>>'{}')>254 or e.value#>>'{}'~'[\x00-\x1f\x7f]'))
 then raise exception 'customer_details_invalid' using errcode='22023';end if;
 email_value:=nullif(lower(btrim(p_snapshot->>'email')),'');
 phone_value:=app_private.normalize_customer_profile_phone(p_snapshot->>'phone');
 name_value:=nullif(btrim(p_snapshot->>'name'),'');
 if (email_value is not null and email_value!~'^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
  or (nullif(btrim(p_snapshot->>'phone'),'') is not null and phone_value is null)
 then raise exception 'customer_contact_invalid' using errcode='22023';end if;
 if p_selected is not null then
  select * into selected from public.customers where tenant_id=p_tenant and id=p_selected for update;
  if selected.id is null or selected.status<>'active' or selected.deleted_at is not null then raise exception 'customer_not_available' using errcode='42501';end if;
  -- A pre-existing business account may use the buyer login email on the order.
  -- Its explicit canonical customer binding takes precedence over that email.
  return selected.id;
 end if;
 if email_value is null and phone_value is null and name_value is null then return null;end if;
 for identity in select kind,value from(values('email',email_value),('phone',phone_value)) i(kind,value) where value is not null order by kind,value loop
  perform pg_advisory_xact_lock(hashtextextended('fulfillment-customer:'||p_tenant::text||':'||identity.kind||':'||identity.value,0));
 end loop;
 select array_agg(distinct id order by id) into ids from(
  select c.id from public.customers c where c.tenant_id=p_tenant and (
   (email_value is not null and lower(btrim(c.email))=email_value)
   or (phone_value is not null and app_private.normalize_customer_profile_phone(c.phone)=phone_value))
  union select i.customer_id from app_private.fulfillment_customer_identifiers i where i.tenant_id=p_tenant
   and ((i.kind='email' and i.value=email_value) or(i.kind='phone' and i.value=phone_value))
 ) matches;
 if cardinality(ids)>1 then raise exception 'customer_identity_conflict' using errcode='23505';end if;
 if cardinality(ids)=1 then
  select * into selected from public.customers where tenant_id=p_tenant and id=ids[1] for update;
  if selected.status<>'active' or selected.deleted_at is not null then raise exception 'customer_not_available' using errcode='42501';end if;
  -- Keep established profile fields. Sale snapshots retain the entered details.
  update public.customers set first_name=case when nullif(btrim(concat_ws(' ',first_name,last_name)),'') is null then name_value else first_name end,
   email=coalesce(nullif(btrim(email),''),email_value),phone=coalesce(nullif(btrim(phone),''),phone_value),updated_at=clock_timestamp()
  where id=selected.id;
 else
  insert into public.customers(tenant_id,first_name,email,phone) values(p_tenant,name_value,email_value,phone_value) returning * into selected;
 end if;
 for identity in select kind,value from(values('email',email_value),('phone',phone_value)) i(kind,value) where value is not null loop
  insert into app_private.fulfillment_customer_identifiers(tenant_id,kind,value,customer_id) values(p_tenant,identity.kind,identity.value,selected.id) on conflict do nothing;
 end loop;
 addr:=p_snapshot->'address';
 if addr is not null and addr<>'null'::jsonb then
  if jsonb_typeof(addr)<>'object' or exists(select 1 from jsonb_each(addr) e where e.key not in('line1','line2','city','region','postal_code','country') or jsonb_typeof(e.value) not in('string','null') or length(e.value#>>'{}')>200 or e.value#>>'{}'~'[\x00-\x1f\x7f]') then raise exception 'customer_address_invalid' using errcode='22023';end if;
  if nullif(btrim(addr->>'line1'),'') is not null and nullif(btrim(addr->>'city'),'') is not null and addr->>'region'~'^[A-Za-z]{2}$' and nullif(btrim(addr->>'postal_code'),'') is not null and coalesce(addr->>'country','US')='US'
   and not exists(select 1 from public.customer_addresses where tenant_id=p_tenant and customer_id=selected.id and kind='shipping' and deleted_at is null
    and line1=btrim(addr->>'line1') and coalesce(line2,'')=coalesce(nullif(btrim(addr->>'line2'),''),'') and city=btrim(addr->>'city') and region=upper(addr->>'region') and postal_code=btrim(addr->>'postal_code') and country='US') then
   insert into public.customer_addresses(tenant_id,customer_id,kind,name,line1,line2,city,region,postal_code,country)
   values(p_tenant,selected.id,'shipping',name_value,btrim(addr->>'line1'),nullif(btrim(addr->>'line2'),''),btrim(addr->>'city'),upper(addr->>'region'),btrim(addr->>'postal_code'),'US');
  end if;
 end if;
 return selected.id;
end$$;
revoke all on function app_private.resolve_fulfillment_sale_customer(uuid,jsonb,uuid) from public,anon,authenticated,service_role;

create function public.save_fulfillment_sale_customer(p_tenant uuid,p_details jsonb,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_customer_access(p_tenant,true); customer uuid; replay jsonb; result jsonb; payload jsonb;
begin
 if p_request is null or nullif(btrim(p_details->>'name'),'') is null then raise exception 'customer_name_required' using errcode='22023';end if;
 perform 1 from public.tenants where id=p_tenant for share;
 perform 1 from public.fulfillment_client_entitlements where client_tenant_id=p_tenant for share;
 perform 1 from public.fulfillment_client_members where client_tenant_id=p_tenant and user_id=actor for share;
 perform 1 from public.tenant_members where tenant_id=p_tenant and user_id=actor for share;
 perform 1 from public.platform_members where user_id=actor for share;
 if app_private.require_fulfillment_customer_access(p_tenant,true)<>actor then raise exception 'customer_actor_changed' using errcode='42501';end if;
 payload:=jsonb_build_object('tenant_id',p_tenant,'details',p_details);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'save_sale_customer',payload);
 if replay is not null then return replay;end if;
 customer:=app_private.resolve_fulfillment_sale_customer(p_tenant,p_details);
 result:=jsonb_build_object('tenant_id',p_tenant,'request_id',p_request,'entered_details',p_details,'customer',app_private.fulfillment_customer_card(p_tenant,customer));
 insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id) values(p_tenant,actor,'sale_customer_saved',customer);
 return app_private.finish_fulfillment_access_request(actor,p_request,'save_sale_customer',payload,result);
end$$;

create function public.search_fulfillment_sale_customers(p_tenant uuid,p_query text,p_after uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_customer_access(p_tenant); term text:=lower(btrim(p_query)); digits text; manager boolean; result jsonb;
begin
 manager:=app_private.has_fulfillment_client_capability(actor,p_tenant,'client.pos.manage') or app_private.has_fulfillment_client_capability(actor,p_tenant,'client.orders.read');
 if term is null or length(term)>100 or term~'[\x00-\x1f\x7f]' or (length(term)<2 and not(manager and term='')) then raise exception 'customer_search_invalid' using errcode='22023';end if;
 digits:=regexp_replace(term,'[^0-9]','','g');
 select coalesce(jsonb_agg(app_private.fulfillment_customer_card(p_tenant,id) order by id),'[]'::jsonb) into result from(
  select c.id from public.customers c where c.tenant_id=p_tenant and c.deleted_at is null and c.status='active' and(p_after is null or c.id>p_after)
   and(term='' or strpos(lower(concat_ws(' ',c.first_name,c.last_name)),term)>0
    or(length(digits)>=3 and strpos(coalesce(app_private.normalize_customer_profile_phone(c.phone),''),digits)>0)
    or exists(select 1 from app_private.fulfillment_customer_identifiers i where i.tenant_id=p_tenant and i.customer_id=c.id and i.kind='phone' and length(digits)>=3 and strpos(i.value,digits)>0))
  order by c.id limit 25
 ) found;
 return jsonb_build_object('tenant_id',p_tenant,'customers',result,'next_after',case when jsonb_array_length(result)=25 then result->24->>'customer_id' else null end);
end$$;

create function app_private.capture_order_customer() returns trigger
language plpgsql security definer set search_path='' as $$
declare details jsonb; address jsonb;begin
 if new.customer_id is not null then
  perform app_private.resolve_fulfillment_sale_customer(new.tenant_id,'{}'::jsonb,new.customer_id);return new;
 end if;
 address:=coalesce(new.shipping_address,'{}'::jsonb);
 details:=jsonb_build_object('name',address->>'name','email',new.email,'phone',new.phone,
  'address',jsonb_build_object('line1',address->>'line1','line2',address->>'line2','city',address->>'city','region',address->>'region','postal_code',address->>'postal_code','country',coalesce(address->>'country','US')));
 new.customer_id:=app_private.resolve_fulfillment_sale_customer(new.tenant_id,details);
 return new;
end$$;
revoke all on function app_private.capture_order_customer() from public,anon,authenticated,service_role;
create trigger capture_sale_customer before insert on public.orders for each row execute function app_private.capture_order_customer();

create function public.read_fulfillment_customer_history(p_tenant uuid,p_customer uuid,p_after timestamptz default null,p_after_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor(); result jsonb; card jsonb;begin
 if not(app_private.has_fulfillment_client_capability(actor,p_tenant,'client.orders.read') or app_private.has_fulfillment_client_capability(actor,p_tenant,'client.pos.manage')) then raise exception 'customer_history_access_required' using errcode='42501';end if;
 if (p_after is null)<>(p_after_id is null) then raise exception 'customer_history_cursor_invalid' using errcode='22023';end if;
 card:=app_private.fulfillment_customer_card(p_tenant,p_customer);
 if card is null then raise exception 'customer_not_available' using errcode='42501';end if;
 select coalesce(jsonb_agg(row order by row->>'created_at' desc,row->>'order_id' desc),'[]'::jsonb) into result from(
  select jsonb_build_object('order_id',o.id,'order_number',o.order_number,'created_at',o.created_at,'status',o.status,'payment_status',o.payment_status,'currency',o.currency,'total_cents',o.total_cents,
   'payment_attempts',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'status',t.status,'amount_cents',t.amount_cents,'refunded_amount_cents',t.refunded_amount_cents,'currency',t.currency,'created_at',t.created_at) order by t.created_at,t.id) from public.payment_transactions t where t.tenant_id=p_tenant and t.order_id=o.id),'[]'::jsonb),
   'recorded_payments',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'record_type',r.record_type,'payment_method',r.payment_method,'amount_cents',r.amount_cents,'currency',r.currency,'received_at',r.received_at) order by r.received_at,r.id) from public.order_payment_records r where r.tenant_id=p_tenant and r.order_id=o.id),'[]'::jsonb)) row
  from public.orders o where o.tenant_id=p_tenant and o.customer_id=p_customer and(p_after is null or(o.created_at,o.id)<(p_after,p_after_id)) order by o.created_at desc,o.id desc limit 25
 ) history;
 return jsonb_build_object('tenant_id',p_tenant,'customer',card,'orders',result,'next_after',case when jsonb_array_length(result)=25 then jsonb_build_object('created_at',result->24->>'created_at','order_id',result->24->>'order_id') else null end);
end$$;

revoke all on function public.save_fulfillment_sale_customer(uuid,jsonb,uuid),public.search_fulfillment_sale_customers(uuid,text,uuid),public.read_fulfillment_customer_history(uuid,uuid,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.save_fulfillment_sale_customer(uuid,jsonb,uuid),public.search_fulfillment_sale_customers(uuid,text,uuid),public.read_fulfillment_customer_history(uuid,uuid,timestamptz,uuid) to authenticated;
commit;
