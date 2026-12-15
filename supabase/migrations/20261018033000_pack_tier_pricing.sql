-- LOCAL ONLY. Separately approved hosted installation required.
-- Reviewed initial per-registered-package prices. No legacy ten-unit rewrite,
-- business-mode approval, customer assignment, stock or payment mutation.
begin;
create table app_private.fulfillment_pack_tier_price_events (
 id uuid primary key,
 owner_tenant_id uuid not null references public.tenants(id),
 variant_id uuid not null unique references app_private.fulfillment_variant_packs(variant_id),
 actor_user_id uuid not null references auth.users(id), request_id uuid not null,
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 terms jsonb not null check(jsonb_typeof(terms)='object'),
 review jsonb not null check(jsonb_typeof(review)='object'),
 result jsonb not null check(jsonb_typeof(result)='object'),
 created_at timestamptz not null, unique(actor_user_id,request_id)
);
alter table app_private.fulfillment_pack_tier_price_events enable row level security;
revoke all on app_private.fulfillment_pack_tier_price_events from public,anon,authenticated,service_role;
create trigger protect_fulfillment_pack_tier_price_events before update or delete
 on app_private.fulfillment_pack_tier_price_events for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.pack_tier_price_snapshot(p_owner uuid,p_variant uuid,p_write boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner);
 settings app_private.organization_pricing_settings; product public.products; variant public.product_variants;
 pack app_private.fulfillment_variant_packs; family app_private.fulfillment_product_families;
begin
 select * into settings from app_private.organization_pricing_settings where tenant_id=p_owner for share nowait;
 if settings.tenant_id is null then raise exception 'pos_pricing_setup_required' using errcode='23514';end if;
 if settings.mode<>'organization_tier' then raise exception 'fulfillment_pack_tier_mode_required' using errcode='23514';end if;
 select * into pack from app_private.fulfillment_variant_packs where variant_id=p_variant;
 -- Parent before variant, matching product-publication lock order.
 if p_write then
  select * into product from public.products where id=pack.product_id and tenant_id=p_owner for update nowait;
  select * into variant from public.product_variants where id=p_variant and tenant_id=p_owner for update nowait;
 else
  select * into product from public.products where id=pack.product_id and tenant_id=p_owner for share nowait;
  select * into variant from public.product_variants where id=p_variant and tenant_id=p_owner for share nowait;
 end if;
 select * into family from app_private.fulfillment_product_families where product_id=pack.product_id and tenant_id=p_owner;
 if product.id is null or variant.id is null or family.product_id is null or variant.product_id<>product.id or
  product.deleted_at is not null or product.status not in('draft','active') or variant.deleted_at is not null or
  variant.status not in('hidden','active') or variant.currency<>'USD' or variant.sku is distinct from pack.sku then
  raise exception 'fulfillment_pack_tier_identity_required' using errcode='23514';end if;
 if exists(select 1 from app_private.fulfillment_pack_tier_price_events where variant_id=p_variant) then
  raise exception 'fulfillment_pack_tier_initial_only' using errcode='23514';end if;
 perform app_private.require_product_publication_authority(p_owner);
 return jsonb_build_object('owner_tenant_id',p_owner,'product_id',product.id,'variant_id',p_variant,
  'family_code',family.family_code,'product_name',product.name,'variant_name',variant.name,'sku',pack.sku,
  'units_per_pack',pack.units_per_pack,'currency',variant.currency,'classification',product.classification,
  'requires_age_gate',product.requires_age_gate,'compliance_summary',product.compliance_summary,
  'product_status',product.status,'variant_status',variant.status,'product_visible',product.public_visible,
  'variant_visible',variant.public_visible,'base_price_cents',variant.price_cents,
  'product_updated_at',to_char(product.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'variant_updated_at',to_char(variant.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'pricing_mode',settings.mode,'pricing_approved_by',settings.approved_by,
  'pricing_approval_reference',settings.approval_reference,'pricing_created_at',settings.created_at);
exception when lock_not_available then raise exception 'fulfillment_pack_tier_busy' using errcode='40001';
end $$;
revoke all on function app_private.pack_tier_price_snapshot(uuid,uuid,boolean) from public,anon,authenticated,service_role;

create function public.read_fulfillment_pack_tier_price_review(p_owner uuid,p_variant uuid)
returns jsonb language sql security definer set search_path='' as $$
 select app_private.pack_tier_price_snapshot(p_owner,p_variant,false);
$$;
revoke all on function public.read_fulfillment_pack_tier_price_review(uuid,uuid) from public,anon,service_role;
grant execute on function public.read_fulfillment_pack_tier_price_review(uuid,uuid) to authenticated;

create function public.approve_fulfillment_pack_tier_price(p_owner uuid,p_variant uuid,p_snapshot jsonb,p_terms jsonb,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner); payload jsonb; replay jsonb;
 current_snapshot jsonb; term jsonb; field text; tier text; value_number numeric;
 event_id uuid:=gen_random_uuid(); recorded timestamptz:=clock_timestamp(); result jsonb;
begin
 if p_snapshot is null or jsonb_typeof(p_snapshot)<>'object' or p_terms is null or jsonb_typeof(p_terms)<>'object' or
  not(p_terms ?& array['tier_2','tier_3']) or p_terms-array['tier_2','tier_3']<>'{}'::jsonb or
  jsonb_typeof(p_terms->'tier_2')<>'object' or jsonb_typeof(p_terms->'tier_3') not in('object','null') then
  raise exception 'fulfillment_pack_tier_terms_invalid' using errcode='22023';end if;
 foreach tier in array array['tier_2','tier_3'] loop
  term:=p_terms->tier;
  if term='null'::jsonb then continue;end if;
  if not(term ?& array['unit_price_cents','minimum_quantity','quantity_increment','maximum_quantity']) or
   term-array['unit_price_cents','minimum_quantity','quantity_increment','maximum_quantity']<>'{}'::jsonb then
   raise exception 'fulfillment_pack_tier_terms_invalid' using errcode='22023';end if;
  foreach field in array array['unit_price_cents','minimum_quantity','quantity_increment','maximum_quantity'] loop
   if jsonb_typeof(term->field) is distinct from 'number' then raise exception 'fulfillment_pack_tier_terms_invalid' using errcode='22023';end if;
   value_number:=(term->>field)::numeric;
   if value_number<>trunc(value_number) or value_number<1 or value_number>(case when field='unit_price_cents' then 100000000 else 100000 end) then
    raise exception 'fulfillment_pack_tier_terms_invalid' using errcode='22023';end if;
  end loop;
  if (term->>'minimum_quantity')::integer>(term->>'maximum_quantity')::integer then
   raise exception 'fulfillment_pack_tier_terms_invalid' using errcode='22023';end if;
 end loop;
 if p_review is null or jsonb_typeof(p_review)<>'object' or
  not(p_review ?& array['reference','notes','identity_checked','prices_checked','package_rules_checked']) or
  p_review-array['reference','notes','identity_checked','prices_checked','package_rules_checked']<>'{}'::jsonb or
  jsonb_typeof(p_review->'reference')<>'string' or length(btrim(p_review->>'reference')) not between 1 and 120 or
  p_review->>'reference' ~ '[[:cntrl:]]' or jsonb_typeof(p_review->'notes')<>'string' or
  length(btrim(p_review->>'notes')) not between 1 and 2000 or
  p_review->'identity_checked' is distinct from 'true'::jsonb or p_review->'prices_checked' is distinct from 'true'::jsonb or
  p_review->'package_rules_checked' is distinct from 'true'::jsonb then
  raise exception 'fulfillment_pack_tier_review_required' using errcode='22023';end if;
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'variant_id',p_variant,'snapshot',p_snapshot,'terms',p_terms,'review',p_review);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'pack_tier_price_approved',payload);
 perform app_private.require_product_publication_authority(p_owner);
 if replay is not null then return replay||jsonb_build_object('replayed',true);end if;
 current_snapshot:=app_private.pack_tier_price_snapshot(p_owner,p_variant,true);
 if current_snapshot is distinct from p_snapshot then raise exception 'fulfillment_pack_tier_changed' using errcode='40001';end if;
 result:=jsonb_build_object('owner_tenant_id',p_owner,'variant_id',p_variant,'price_event_id',event_id,
  'actor_user_id',actor,'recorded_at',recorded,'status','pack_tier_price_recorded','snapshot',current_snapshot,'terms',p_terms,
  'inventory_changed',false,'catalog_assigned',false,'pricing_settings_changed',false,'customer_consumption_supported',false,'replayed',false);
 insert into app_private.fulfillment_pack_tier_price_events(id,owner_tenant_id,variant_id,actor_user_id,request_id,snapshot,terms,review,result,created_at)
  values(event_id,p_owner,p_variant,actor,p_request,current_snapshot,p_terms,p_review,result,recorded);
 return app_private.finish_fulfillment_access_request(actor,p_request,'pack_tier_price_approved',payload,result);
end $$;
revoke all on function public.approve_fulfillment_pack_tier_price(uuid,uuid,jsonb,jsonb,jsonb,uuid) from public,anon,service_role;
grant execute on function public.approve_fulfillment_pack_tier_price(uuid,uuid,jsonb,jsonb,jsonb,uuid) to authenticated;

create function public.read_fulfillment_pack_tier_price_event(p_owner uuid,p_event uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare event app_private.fulfillment_pack_tier_price_events;
begin
 perform app_private.require_product_publication_authority(p_owner);
 select * into event from app_private.fulfillment_pack_tier_price_events where id=p_event and owner_tenant_id=p_owner;
 if event.id is null then raise exception 'fulfillment_pack_tier_event_denied' using errcode='42501';end if;
 return to_jsonb(event);
end $$;
revoke all on function public.read_fulfillment_pack_tier_price_event(uuid,uuid) from public,anon,service_role;
grant execute on function public.read_fulfillment_pack_tier_price_event(uuid,uuid) to authenticated;

create function app_private.check_pack_tier_price_binding()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.fulfillment_access_request_receipts receipt
  where receipt.actor_user_id=new.actor_user_id and receipt.request_id=new.request_id and receipt.action='pack_tier_price_approved'
  and receipt.payload=jsonb_build_object('owner_tenant_id',new.owner_tenant_id,'variant_id',new.variant_id,'snapshot',new.snapshot,'terms',new.terms,'review',new.review)
  and receipt.result=new.result) or
  new.result->>'price_event_id' is distinct from new.id::text or new.snapshot->>'variant_id' is distinct from new.variant_id::text or
  new.snapshot->>'owner_tenant_id' is distinct from new.owner_tenant_id::text or
  new.result->>'actor_user_id' is distinct from new.actor_user_id::text or new.result->'snapshot' is distinct from new.snapshot or
  new.result->'terms' is distinct from new.terms then
  raise exception 'fulfillment_pack_tier_audit_required' using errcode='23514';end if;
 return null;
end $$;
revoke all on function app_private.check_pack_tier_price_binding() from public,anon,authenticated,service_role;
create constraint trigger pack_tier_price_audit_binding after insert on app_private.fulfillment_pack_tier_price_events
 deferrable initially deferred for each row execute function app_private.check_pack_tier_price_binding();
commit;
