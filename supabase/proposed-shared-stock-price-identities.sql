-- Explicitly reviewed identity links. Prices continue to come from current
-- approved seller books; no stock, price amount, login or membership is copied.
begin;
create table app_private.shared_stock_price_identity_reviews(
 id uuid primary key default gen_random_uuid(),client_id uuid not null references public.tenants(id),
 actor_id uuid not null references auth.users(id),request_id uuid not null,
 snapshot jsonb not null,reference text not null,result jsonb not null,
 created_at timestamptz not null default clock_timestamp(),unique(actor_id,request_id)
);
create table app_private.shared_stock_price_identity_links(
 review_id uuid not null references app_private.shared_stock_price_identity_reviews(id),
 client_id uuid not null references public.tenants(id),source_owner_id uuid not null references public.tenants(id),
 source_product_id uuid not null references public.products(id),
 seller_code text not null,seller_name text not null,seller_specification text not null,
 source_code text not null,source_name text not null,source_specification text not null,
 primary key(client_id,source_product_id,seller_code,seller_specification)
);
alter table app_private.shared_stock_price_identity_reviews enable row level security;
alter table app_private.shared_stock_price_identity_links enable row level security;
revoke all on app_private.shared_stock_price_identity_reviews,app_private.shared_stock_price_identity_links from public,anon,authenticated,service_role;
create trigger protect_shared_stock_price_identity_reviews before update or delete on app_private.shared_stock_price_identity_reviews
 for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_shared_stock_price_identity_links before update or delete on app_private.shared_stock_price_identity_links
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.require_shared_stock_price_manager(p_client uuid)returns uuid
language plpgsql security invoker set search_path=''as $$
declare actor uuid:=app_private.require_company_quote_actor(p_client);
begin
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.pricing.manage')then
  raise exception 'shared_stock_price_manager_required'using errcode='42501';end if;
 return actor;
end $$;
revoke all on function app_private.require_shared_stock_price_manager(uuid)from public,anon,authenticated,service_role;

create function public.read_shared_stock_price_identity_review(p_client uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_shared_stock_price_manager(p_client);catalog jsonb;items jsonb;
begin
 catalog:=app_private.shared_pos_catalog(p_client);
 with sources as materialized(
  select distinct p.id product_id,p.tenant_id owner_id,p.name,
   source.value->>'source_code' code,source.value->>'specification' specification,
   coalesce(source.value->>'sale_unit_label','') unit_label
  from public.products p join public.product_variants v on v.product_id=p.id and v.tenant_id=p.tenant_id and v.deleted_at is null
  join app_private.fulfillment_selling_price_variants m on m.variant_id=v.id and m.seller_tenant_id=p.tenant_id
  join app_private.fulfillment_selling_price_sellers s on s.seller_tenant_id=m.seller_tenant_id and s.book_id=m.book_id and s.status='active'
  join app_private.fulfillment_selling_price_books b on b.id=s.book_id
  join public.fulfillment_provider_accounts provider on provider.operator_tenant_id=p.tenant_id and provider.status='active'
  cross join lateral(values(b.retail_rows->m.retail_index),(b.wholesale_rows->m.wholesale_index))source(value)
  where p.status='active'and p.deleted_at is null and source.value is not null
   and source.value->>'catalog_status'is distinct from 'removed'
   and app_private.is_fulfillment_provider_manager(actor,provider.id)
   and exists(select 1 from app_private.fulfillment_product_publication_events e where e.owner_tenant_id=p.tenant_id and e.product_id=p.id)
   and exists(select 1 from jsonb_array_elements(catalog->'stock'->'rows')r where r->>'owner_id'=p.tenant_id::text and r->>'product_id'=p.id::text)
 ), seller_rows as(
  select 'retail'::text mode,x.ordinality-1 source_index,x.value source
   from jsonb_array_elements(catalog->'setup'->'retail_rows')with ordinality x(value,ordinality)
  union all select 'tier_2',x.ordinality-1,x.value
   from jsonb_array_elements(catalog->'setup'->'wholesale_rows')with ordinality x(value,ordinality)
 ), candidates as(
  select r.mode,r.source_index,r.source,s.product_id,s.owner_id,s.code source_code,s.name source_name,s.specification source_specification
  from seller_rows r join sources s on r.source->>'name'=s.name and r.source->>'specification'=s.specification
   and coalesce(r.source->>'sale_unit_label','')=s.unit_label and r.source->>'source_code'<>s.code
  where r.source->>'catalog_status'is distinct from 'removed'
   and not exists(select 1 from jsonb_array_elements(catalog->'price_stock_links')l
    where l->>'mode'=r.mode and(l->>'source_index')::integer=r.source_index)
   and exists(select 1 from app_private.fulfillment_selling_price_variants m
    join app_private.fulfillment_selling_price_sellers binding on binding.seller_tenant_id=m.seller_tenant_id and binding.book_id=m.book_id and binding.status='active'
    join public.product_variants v on v.id=m.variant_id and v.tenant_id=p_client and v.deleted_at is null
    join public.products p on p.id=v.product_id and p.tenant_id=p_client and p.deleted_at is null and p.name=r.source->>'name'
    where m.seller_tenant_id=p_client and(case when r.mode='retail'then m.retail_index else m.wholesale_index end)=r.source_index)
 ), unambiguous as(
  select mode,source_index from candidates group by mode,source_index having count(distinct(product_id,owner_id,source_code,source_specification))=1
 )select coalesce(jsonb_agg(jsonb_build_object('mode',c.mode,'source_index',c.source_index,'seller_row',c.source,
  'source_product_id',c.product_id,'source_owner_id',c.owner_id,'source_code',c.source_code,
  'source_name',c.source_name,'source_specification',c.source_specification)order by c.mode,c.source_index),'[]'::jsonb)
 into items from candidates c join unambiguous u using(mode,source_index);
 return jsonb_build_object('actor_id',actor,'client_id',p_client,'book_id',catalog->'setup'->'book_id',
  'binding_version',catalog->'setup'->'binding_version','items',items);
end $$;
revoke all on function public.read_shared_stock_price_identity_review(uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_shared_stock_price_identity_review(uuid)to authenticated;

create function public.approve_shared_stock_price_identities(p_client uuid,p_request uuid,p_expected jsonb,p_reference text,p_reviewed boolean)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_shared_stock_price_manager(p_client);current_review jsonb;payload jsonb;previous jsonb;
 review_id uuid:=gen_random_uuid();reference text:=btrim(p_reference);entry jsonb;result jsonb;
begin
 if p_request is null or p_reviewed is distinct from true or reference is null or length(reference)not between 1 and 120
  or reference~'[[:cntrl:]]'or p_expected is null then raise exception 'shared_stock_price_review_invalid'using errcode='22023';end if;
 payload:=jsonb_build_object('client_id',p_client,'expected',p_expected,'reference',reference);
 previous:=app_private.begin_fulfillment_access_request(actor,p_request,'approve_shared_stock_price_identities',payload);
 if previous is not null then return previous;end if;
 -- Existing seller/source pricing writes use the same lock; amounts cannot
 -- change between the reviewed identity evidence and this approval.
 perform pg_advisory_xact_lock(hashtextextended('company_price_revision',0));
 perform app_private.require_shared_stock_price_manager(p_client);
 current_review:=public.read_shared_stock_price_identity_review(p_client);
 if current_review is distinct from p_expected then raise exception 'shared_stock_price_review_changed'using errcode='40001';end if;
 if jsonb_array_length(current_review->'items')=0 then raise exception 'shared_stock_price_no_links'using errcode='23514';end if;
 result:=jsonb_build_object('review_id',review_id,'client_id',p_client,'actor_id',actor,'request_id',p_request,
  'reviewed_rows',jsonb_array_length(current_review->'items'),'reference',reference);
 insert into app_private.shared_stock_price_identity_reviews(id,client_id,actor_id,request_id,snapshot,reference,result)
 values(review_id,p_client,actor,p_request,current_review,reference,result);
 for entry in select value from jsonb_array_elements(current_review->'items')loop
  insert into app_private.shared_stock_price_identity_links(review_id,client_id,source_owner_id,source_product_id,
   seller_code,seller_name,seller_specification,source_code,source_name,source_specification)
  values(review_id,p_client,(entry->>'source_owner_id')::uuid,(entry->>'source_product_id')::uuid,
   entry->'seller_row'->>'source_code',entry->'seller_row'->>'name',entry->'seller_row'->>'specification',
   entry->>'source_code',entry->>'source_name',entry->>'source_specification')on conflict do nothing;
  if not exists(select 1 from app_private.shared_stock_price_identity_links l where l.client_id=p_client
   and l.source_product_id=(entry->>'source_product_id')::uuid and l.seller_code=entry->'seller_row'->>'source_code'
   and l.seller_specification=entry->'seller_row'->>'specification'
   and (l.source_owner_id,l.seller_name,l.source_code,l.source_name,l.source_specification) is not distinct from
    ((entry->>'source_owner_id')::uuid,entry->'seller_row'->>'name',entry->>'source_code',entry->>'source_name',entry->>'source_specification'))then
   raise exception 'shared_stock_price_identity_conflict'using errcode='23514';end if;
 end loop;
 perform app_private.finish_fulfillment_access_request(actor,p_request,'approve_shared_stock_price_identities',payload,result);
 return result;
end $$;
revoke all on function public.approve_shared_stock_price_identities(uuid,uuid,jsonb,text,boolean)from public,anon,authenticated,service_role;
grant execute on function public.approve_shared_stock_price_identities(uuid,uuid,jsonb,text,boolean)to authenticated;

create function public.read_shared_stock_price_identity_result(p_client uuid,p_request uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_shared_stock_price_manager(p_client);result jsonb;
begin
 select r.result into result from app_private.shared_stock_price_identity_reviews r
 where r.client_id=p_client and r.actor_id=actor and r.request_id=p_request;
 return result;
end $$;
revoke all on function public.read_shared_stock_price_identity_result(uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_shared_stock_price_identity_result(uuid,uuid)to authenticated;
commit;
