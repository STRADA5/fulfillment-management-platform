-- LOCAL ONLY: separate exact hosted approval, backup/restore and ACL review.
-- Initial registered-draft activation, not stock release or buyer assignment.
begin;
create table app_private.fulfillment_product_publication_events (
 id uuid primary key, owner_tenant_id uuid not null references public.tenants(id),
 product_id uuid not null unique references app_private.fulfillment_product_families(product_id),
 actor_user_id uuid not null references auth.users(id), request_id uuid not null,
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 review jsonb not null check(jsonb_typeof(review)='object'),
 result jsonb not null check(jsonb_typeof(result)='object'),
 created_at timestamptz not null, unique(actor_user_id,request_id)
);
alter table app_private.fulfillment_product_publication_events enable row level security;
revoke all on app_private.fulfillment_product_publication_events from public,anon,authenticated,service_role;
create trigger protect_fulfillment_product_publication_events before update or delete
 on app_private.fulfillment_product_publication_events for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.require_product_publication_authority(p_owner uuid)
returns uuid language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_catalog_writer(p_owner);
begin
 if not app_private.has_fulfillment_client_capability(actor,p_owner,'client.pricing.manage') then
  raise exception 'fulfillment_publication_pricing_authority_required' using errcode='42501'; end if;
 return actor;
end $$;
revoke all on function app_private.require_product_publication_authority(uuid) from public,anon,authenticated,service_role;

create function app_private.product_publication_snapshot(p_owner uuid,p_product uuid,p_write boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare product public.products; variant public.product_variants; family app_private.fulfillment_product_families;
 pack app_private.fulfillment_variant_packs; mode_value text; packs jsonb:='[]'; actor uuid;
begin
 actor:=app_private.require_product_publication_authority(p_owner);
 -- Never create/approve settings. Organization-tier arithmetic needs its own
 -- general-pack review before this new initial-draft workflow can use it.
 select mode into mode_value from app_private.organization_pricing_settings where tenant_id=p_owner for share nowait;
 if mode_value is null then raise exception 'pos_pricing_setup_required' using errcode='23514'; end if;
 if mode_value<>'standard' then raise exception 'fulfillment_publication_pack_pricing_unsupported' using errcode='23514'; end if;
 if p_write then select * into product from public.products where id=p_product and tenant_id=p_owner for update nowait;
 else select * into product from public.products where id=p_product and tenant_id=p_owner for share nowait; end if;
 select * into family from app_private.fulfillment_product_families where product_id=p_product and tenant_id=p_owner;
 if product.id is null or family.product_id is null or product.deleted_at is not null or product.status<>'draft' or product.public_visible then
  raise exception 'fulfillment_publication_initial_draft_required' using errcode='23514'; end if;
 if p_write then
  perform 1 from public.product_variants where product_id=p_product order by id for update nowait;
 else perform 1 from public.product_variants where product_id=p_product order by id for share nowait; end if;
 for variant in select * from public.product_variants where product_id=p_product order by id loop
  select * into pack from app_private.fulfillment_variant_packs where variant_id=variant.id and product_id=p_product;
  if pack.variant_id is null or variant.tenant_id<>p_owner or variant.deleted_at is not null or variant.status<>'hidden' or variant.public_visible or
    variant.currency<>'USD' or variant.price_cents not between 1 and 100000000 or
    variant.sku is distinct from pack.sku or variant.sku is distinct from (family.family_code||(case when pack.units_per_pack=1 then '-S1' else '-K'||pack.units_per_pack::text end)) then
   raise exception 'fulfillment_publication_pack_review_required' using errcode='23514'; end if;
  packs:=packs||jsonb_build_array(jsonb_build_object('variant_id',variant.id,'sku',variant.sku,'units_per_pack',pack.units_per_pack,
   'price_cents',variant.price_cents,'currency',variant.currency,'status',variant.status,'public_visible',variant.public_visible,
   'updated_at',to_char(variant.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')));
 end loop;
 if jsonb_array_length(packs) not between 1 and 4 or exists(select 1 from public.bulk_buyer_catalog where tenant_id=p_owner
   and variant_id in(select id from public.product_variants where product_id=p_product)) then
  raise exception 'fulfillment_publication_initial_draft_required' using errcode='23514'; end if;
 perform app_private.require_product_publication_authority(p_owner);
 return jsonb_build_object('owner_tenant_id',p_owner,'product_id',p_product,'name',product.name,'family_code',family.family_code,
  'classification',product.classification,'requires_age_gate',product.requires_age_gate,'compliance_summary',product.compliance_summary,
  'status',product.status,'public_visible',product.public_visible,'pricing_mode',mode_value,
  'product_updated_at',to_char(product.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'packs',packs);
exception when lock_not_available then raise exception 'fulfillment_publication_busy' using errcode='40001';
end $$;
revoke all on function app_private.product_publication_snapshot(uuid,uuid,boolean) from public,anon,authenticated,service_role;

create function public.read_fulfillment_product_publication(p_owner uuid,p_product uuid)
returns jsonb language sql security definer set search_path='' as $$
 select app_private.product_publication_snapshot(p_owner,p_product,false);
$$;
revoke all on function public.read_fulfillment_product_publication(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_product_publication(uuid,uuid) to authenticated;

create function public.mark_fulfillment_product_catalog_ready(p_owner uuid,p_product uuid,p_snapshot jsonb,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner); payload jsonb; replay jsonb; current_snapshot jsonb;
 result jsonb; event_id uuid:=gen_random_uuid(); recorded timestamptz:=clock_timestamp();
begin
 if p_snapshot is null or jsonb_typeof(p_snapshot)<>'object' or p_review is null or jsonb_typeof(p_review)<>'object' or
   not(p_review ?& array['reference','notes','identity_checked','prices_checked','compliance_checked']) or
   p_review-array['reference','notes','identity_checked','prices_checked','compliance_checked']<>'{}'::jsonb or
   jsonb_typeof(p_review->'reference')<>'string' or length(btrim(p_review->>'reference')) not between 1 and 120 or
   p_review->>'reference' ~ '[[:cntrl:]]' or jsonb_typeof(p_review->'notes')<>'string' or
   length(btrim(p_review->>'notes')) not between 1 and 2000 or
   p_review->'identity_checked'<>'true'::jsonb or p_review->'prices_checked'<>'true'::jsonb or p_review->'compliance_checked'<>'true'::jsonb then
  raise exception 'fulfillment_publication_review_required' using errcode='22023'; end if;
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'product_id',p_product,'snapshot',p_snapshot,'review',p_review);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'product_catalog_ready',payload);
 perform app_private.require_product_publication_authority(p_owner);
 if replay is not null then return replay||jsonb_build_object('replayed',true); end if;
 current_snapshot:=app_private.product_publication_snapshot(p_owner,p_product,true);
 if current_snapshot is distinct from p_snapshot then raise exception 'fulfillment_publication_changed' using errcode='40001'; end if;
 update public.products set status='active',public_visible=true where id=p_product and tenant_id=p_owner;
 update public.product_variants set status='active',public_visible=true where product_id=p_product and tenant_id=p_owner;
 perform app_private.require_product_publication_authority(p_owner);
 result:=jsonb_build_object('owner_tenant_id',p_owner,'product_id',p_product,'publication_event_id',event_id,'actor_user_id',actor,
  'recorded_at',recorded,'status','product_catalog_ready','product_status','active','public_visible',true,
  'snapshot',current_snapshot,'inventory_changed',false,'catalog_assigned',false,'pricing_settings_changed',false,'replayed',false);
 insert into app_private.fulfillment_product_publication_events(id,owner_tenant_id,product_id,actor_user_id,request_id,snapshot,review,result,created_at)
  values(event_id,p_owner,p_product,actor,p_request,current_snapshot,p_review,result,recorded);
 return app_private.finish_fulfillment_access_request(actor,p_request,'product_catalog_ready',payload,result);
end $$;
revoke all on function public.mark_fulfillment_product_catalog_ready(uuid,uuid,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.mark_fulfillment_product_catalog_ready(uuid,uuid,jsonb,jsonb,uuid) to authenticated;

create function public.read_fulfillment_product_publication_event(p_owner uuid,p_event uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare event app_private.fulfillment_product_publication_events;
begin
 perform app_private.require_product_publication_authority(p_owner);
 select * into event from app_private.fulfillment_product_publication_events where id=p_event and owner_tenant_id=p_owner;
 if event.id is null then raise exception 'fulfillment_publication_event_denied' using errcode='42501'; end if;
 return to_jsonb(event);
end $$;
revoke all on function public.read_fulfillment_product_publication_event(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_product_publication_event(uuid,uuid) to authenticated;

create function app_private.check_product_publication_binding()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.fulfillment_access_request_receipts receipt
   where receipt.actor_user_id=new.actor_user_id and receipt.request_id=new.request_id and receipt.action='product_catalog_ready'
   and receipt.payload=jsonb_build_object('owner_tenant_id',new.owner_tenant_id,'product_id',new.product_id,'snapshot',new.snapshot,'review',new.review)
   and receipt.result=new.result) or
   new.result->>'publication_event_id' is distinct from new.id::text or new.result->>'product_id' is distinct from new.product_id::text or
   new.result->>'owner_tenant_id' is distinct from new.owner_tenant_id::text or new.result->>'actor_user_id' is distinct from new.actor_user_id::text or
   new.result->'snapshot' is distinct from new.snapshot then
  raise exception 'fulfillment_publication_audit_required' using errcode='23514'; end if;
 return null;
end $$;
revoke all on function app_private.check_product_publication_binding() from public,anon,authenticated,service_role;
create constraint trigger product_publication_audit_binding after insert on app_private.fulfillment_product_publication_events
 deferrable initially deferred for each row execute function app_private.check_product_publication_binding();
commit;
