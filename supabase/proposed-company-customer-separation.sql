-- Separate legacy business counterparties from a company's retail customer directory.
-- Original customer/order/buyer ownership and immutable transaction history stay intact.
begin;
create table app_private.fulfillment_customer_business_links(
 tenant_id uuid not null,customer_id uuid not null,
 provider_id uuid not null references public.fulfillment_provider_accounts(id),
 company_tenant_id uuid not null references public.tenants(id),
 actor_user_id uuid not null references auth.users(id),request_id uuid not null unique,
 reason text not null check(length(reason) between 1 and 500),created_at timestamptz not null default clock_timestamp(),
 primary key(tenant_id,customer_id),foreign key(customer_id,tenant_id) references public.customers(id,tenant_id)
);
alter table app_private.fulfillment_customer_business_links enable row level security;
revoke all on app_private.fulfillment_customer_business_links from public,anon,authenticated,service_role;
create trigger protect_customer_business_link before update or delete on app_private.fulfillment_customer_business_links for each row execute function app_private.reject_fulfillment_immutable_change();
CREATE OR REPLACE FUNCTION public.search_fulfillment_sale_customers(p_tenant uuid, p_query text, p_after uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_fulfillment_customer_access(p_tenant); term text:=lower(btrim(p_query)); digits text; manager boolean; result jsonb;
begin
 manager:=app_private.has_fulfillment_client_capability(actor,p_tenant,'client.pos.manage') or app_private.has_fulfillment_client_capability(actor,p_tenant,'client.orders.read');
 if term is null or length(term)>100 or term~'[\x00-\x1f\x7f]' or (length(term)<2 and not(manager and term='')) then raise exception 'customer_search_invalid' using errcode='22023';end if;
 digits:=regexp_replace(term,'[^0-9]','','g');
 select coalesce(jsonb_agg(app_private.fulfillment_customer_card(p_tenant,id) order by id),'[]'::jsonb) into result from(
  select c.id from public.customers c where c.tenant_id=p_tenant and c.deleted_at is null and c.status='active' and not exists(select 1 from app_private.fulfillment_customer_business_links b where b.tenant_id=c.tenant_id and b.customer_id=c.id) and(p_after is null or c.id>p_after)
   and(term='' or strpos(lower(concat_ws(' ',c.first_name,c.last_name)),term)>0
    or(length(digits)>=3 and strpos(coalesce(app_private.normalize_customer_profile_phone(c.phone),''),digits)>0)
    or exists(select 1 from app_private.fulfillment_customer_identifiers i where i.tenant_id=p_tenant and i.customer_id=c.id and i.kind='phone' and length(digits)>=3 and strpos(i.value,digits)>0))
  order by c.id limit 25
 ) found;
 return jsonb_build_object('tenant_id',p_tenant,'customers',result,'next_after',case when jsonb_array_length(result)=25 then result->24->>'customer_id' else null end);
end$function$
;
revoke all on function public.search_fulfillment_sale_customers(uuid,text,uuid) from public,anon,service_role;
grant execute on function public.search_fulfillment_sale_customers(uuid,text,uuid) to authenticated;
commit;
