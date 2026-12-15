-- POS-only source package approval. Existing buyer portal policies, offers and
-- checkout modes remain unchanged. No supplier purchase or payment is created.
begin;
create table app_private.shared_pos_source_package_reviews(
 id uuid primary key default gen_random_uuid(),account_id uuid not null references public.bulk_buyer_accounts(id),
 variant_id uuid not null references public.product_variants(id),owner_id uuid not null references public.tenants(id),
 actor_id uuid not null references auth.users(id),request_id uuid not null,terms jsonb not null,
 reference text not null,created_at timestamptz not null default clock_timestamp(),unique(actor_id,request_id)
);
create index shared_pos_source_package_latest on app_private.shared_pos_source_package_reviews(account_id,variant_id,created_at desc,id desc);
alter table app_private.shared_pos_source_package_reviews enable row level security;
revoke all on app_private.shared_pos_source_package_reviews from public,anon,authenticated,service_role;
create trigger shared_pos_source_package_review_immutable before update or delete on app_private.shared_pos_source_package_reviews
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.shared_pos_source_package_terms(p_account public.bulk_buyer_accounts,p_variant uuid)returns jsonb
language plpgsql security invoker set search_path=''as $$
declare terms jsonb;pack app_private.fulfillment_variant_packs;publication uuid;
begin
 terms:=app_private.registered_pack_tier_price(p_account.tenant_id,p_variant,p_account.pricing_tier,true);
 select * into pack from app_private.fulfillment_variant_packs where variant_id=p_variant for share nowait;
 select e.id into publication from app_private.fulfillment_product_publication_events e
  join public.products p on p.id=e.product_id and p.tenant_id=e.owner_tenant_id and p.status='active'and p.deleted_at is null
  join public.product_variants v on v.id=p_variant and v.product_id=p.id and v.tenant_id=p.tenant_id and v.status='active'and v.public_visible and v.deleted_at is null
  where e.product_id=pack.product_id and e.owner_tenant_id=p_account.tenant_id and v.sku=pack.sku;
 -- Only additional package sizes of products already offered to this buyer.
 if pack.inventory_only or pack.units_per_pack not in(1,6,10,12,100)or publication is null or terms is null or
  (terms->>'unit_price_cents')::integer<=0 or terms->>'minimum_quantity'is distinct from'1'or terms->>'quantity_increment'is distinct from'1'or
  not exists(select 1 from public.bulk_buyer_catalog c join public.product_variants v on v.id=c.variant_id and v.tenant_id=c.tenant_id
   where c.account_id=p_account.id and c.tenant_id=p_account.tenant_id and c.active and v.product_id=pack.product_id)
 then raise exception 'shared_pos_source_package_review_required'using errcode='23514';end if;
 return terms||jsonb_build_object('variant_id',p_variant,'product_id',pack.product_id,'size',pack.units_per_pack,'sku',pack.sku,'publication_id',publication);
end $$;
revoke all on function app_private.shared_pos_source_package_terms(public.bulk_buyer_accounts,uuid)from public,anon,authenticated,service_role;

create function public.read_shared_pos_source_packages(p_account uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare account public.bulk_buyer_accounts;actor uuid;variant record;terms jsonb;items jsonb:='[]';unpriced integer:=0;
begin
 select *into account from public.bulk_buyer_accounts where id=p_account for share nowait;
 if account.id is null or not account.active then raise exception 'shared_pos_source_account_required'using errcode='42501';end if;
 actor:=app_private.lock_customer_access_approval_actor(account.tenant_id);
 perform app_private.buyer_source_target_context(account.tenant_id,account.fulfillment_location_id);
 for variant in select distinct v.id,p.name from public.product_variants v
  join public.products p on p.id=v.product_id and p.tenant_id=v.tenant_id
  join app_private.fulfillment_variant_packs pack on pack.variant_id=v.id and pack.product_id=p.id and pack.sku=v.sku and not pack.inventory_only
  where v.tenant_id=account.tenant_id and v.status='active'and v.public_visible and v.deleted_at is null and p.status='active'and p.deleted_at is null
   and exists(select 1 from public.bulk_buyer_catalog c join public.product_variants offered on offered.id=c.variant_id and offered.tenant_id=c.tenant_id
    where c.account_id=account.id and c.tenant_id=account.tenant_id and c.active and offered.product_id=p.id)
  order by v.id loop
  if jsonb_array_length(items)+unpriced>=1000 then raise exception 'shared_pos_source_package_limit'using errcode='23514';end if;
  begin terms:=app_private.shared_pos_source_package_terms(account,variant.id);
  exception when check_violation then unpriced:=unpriced+1;continue;end;
  items:=items||jsonb_build_array(jsonb_build_object('name',variant.name,'terms',terms));
 end loop;
 return jsonb_build_object('owner_id',account.tenant_id,'account_id',account.id,'account_name',account.name,'actor_id',actor,
  'pricing_tier',account.pricing_tier,'items',items,'unpriced_packages',unpriced);
exception when lock_not_available then raise exception 'shared_pos_source_changed'using errcode='40001';
end $$;
revoke all on function public.read_shared_pos_source_packages(uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_shared_pos_source_packages(uuid)to authenticated;

create function public.approve_shared_pos_source_packages(p_account uuid,p_request uuid,p_reference text,p_reviewed boolean,p_expected jsonb)returns jsonb
language plpgsql security definer set search_path=''as $$
declare account public.bulk_buyer_accounts;actor uuid;payload jsonb;prior jsonb;variant record;terms jsonb;
 approved integer:=0;unpriced integer:=0;result jsonb;
begin
 select * into account from public.bulk_buyer_accounts where id=p_account for share nowait;
 if account.id is null or not account.active then raise exception 'shared_pos_source_account_required'using errcode='42501';end if;
 actor:=app_private.lock_customer_access_approval_actor(account.tenant_id);
 perform app_private.buyer_source_target_context(account.tenant_id,account.fulfillment_location_id);
 if p_request is null or p_reviewed is distinct from true or p_reference is null or length(btrim(p_reference))not between 1 and 120 or p_reference~'[[:cntrl:]]'
 then raise exception 'shared_pos_source_business_review_required'using errcode='22023';end if;
 payload:=jsonb_build_object('account',p_account,'reference',p_reference,'reviewed',p_reviewed,'expected',p_expected);
 perform pg_advisory_xact_lock(hashtextextended('shared-pos-source:'||actor::text||':'||p_request::text,0));
 prior:=app_private.begin_fulfillment_access_request(actor,p_request,'approve_shared_pos_source_packages',payload);
 if prior is not null then return prior;end if;
 if p_expected is null or p_expected is distinct from public.read_shared_pos_source_packages(p_account)then
  raise exception 'shared_pos_source_review_changed'using errcode='40001';end if;
 for variant in select distinct v.id from public.product_variants v
  join public.products p on p.id=v.product_id and p.tenant_id=v.tenant_id
  join app_private.fulfillment_variant_packs pack on pack.variant_id=v.id and pack.product_id=p.id and pack.sku=v.sku and not pack.inventory_only
  where v.tenant_id=account.tenant_id and v.status='active'and v.public_visible and v.deleted_at is null and p.status='active'and p.deleted_at is null
   and exists(select 1 from public.bulk_buyer_catalog c join public.product_variants offered on offered.id=c.variant_id and offered.tenant_id=c.tenant_id
    where c.account_id=account.id and c.tenant_id=account.tenant_id and c.active and offered.product_id=p.id)
  order by v.id loop
  if approved+unpriced>=1000 then raise exception 'shared_pos_source_package_limit'using errcode='23514';end if;
  begin terms:=app_private.shared_pos_source_package_terms(account,variant.id);
  exception when check_violation then unpriced:=unpriced+1;continue;end;
  insert into app_private.shared_pos_source_package_reviews(account_id,variant_id,owner_id,actor_id,request_id,terms,reference)
  values(account.id,variant.id,account.tenant_id,actor,md5(p_request::text||':'||variant.id::text)::uuid,terms,p_reference);
  approved:=approved+1;
 end loop;
 perform app_private.lock_customer_access_approval_actor(account.tenant_id);
 result:=jsonb_build_object('owner_id',account.tenant_id,'account_id',account.id,'actor_id',actor,'request_id',p_request,
  'approved_packages',approved,'unpriced_packages',unpriced,'prices_changed',false,'stock_changed',false,'access_granted',false,'payments_changed',false);
 return app_private.finish_fulfillment_access_request(actor,p_request,'approve_shared_pos_source_packages',payload,result);
exception when lock_not_available then raise exception 'shared_pos_source_changed'using errcode='40001';
end $$;
revoke all on function public.approve_shared_pos_source_packages(uuid,uuid,text,boolean,jsonb)from public,anon,authenticated,service_role;
grant execute on function public.approve_shared_pos_source_packages(uuid,uuid,text,boolean,jsonb)to authenticated;

create function public.read_shared_pos_source_approval(p_account uuid,p_request uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare owner uuid;actor uuid;result jsonb;
begin
 select tenant_id into owner from public.bulk_buyer_accounts where id=p_account;
 actor:=app_private.lock_customer_access_approval_actor(owner);
 select r.result into result from public.fulfillment_access_request_receipts r where r.actor_user_id=actor and r.request_id=p_request
  and r.action='approve_shared_pos_source_packages'and r.payload->>'account'=p_account::text;
 return result;
end $$;
revoke all on function public.read_shared_pos_source_approval(uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_shared_pos_source_approval(uuid,uuid)to authenticated;
commit;
