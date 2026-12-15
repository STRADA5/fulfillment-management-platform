-- LOCAL ONLY. Exact separate hosted approval and backup/ACL review required.
-- Registered package tier prices never fall back to legacy ten-unit arithmetic.
begin;
alter table public.bulk_buyer_catalog add column pack_price_event_id uuid
 references app_private.fulfillment_pack_tier_price_events(id);

create function app_private.registered_pack_tier_price(p_owner uuid,p_variant uuid,p_tier text,p_lock boolean)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare settings app_private.organization_pricing_settings; product public.products; variant public.product_variants;
 pack app_private.fulfillment_variant_packs; event app_private.fulfillment_pack_tier_price_events; terms jsonb;
begin
 select * into pack from app_private.fulfillment_variant_packs where variant_id=p_variant;
 if pack.variant_id is null then return null;end if;
 if p_lock then
  select * into settings from app_private.organization_pricing_settings where tenant_id=p_owner for share nowait;
  select * into product from public.products where id=pack.product_id and tenant_id=p_owner for share nowait;
  select * into variant from public.product_variants where id=p_variant and tenant_id=p_owner for share nowait;
 else
  select * into settings from app_private.organization_pricing_settings where tenant_id=p_owner;
  select * into product from public.products where id=pack.product_id and tenant_id=p_owner;
  select * into variant from public.product_variants where id=p_variant and tenant_id=p_owner;
 end if;
 select * into event from app_private.fulfillment_pack_tier_price_events where variant_id=p_variant and owner_tenant_id=p_owner;
 if event.id is null or settings.mode is distinct from 'organization_tier' or product.id is null or variant.id is null or
  product.deleted_at is not null or variant.deleted_at is not null or product.status not in('draft','active') or
  variant.status not in('hidden','active') or variant.product_id<>product.id or variant.sku is distinct from pack.sku or
  event.snapshot->>'product_id' is distinct from product.id::text or
  event.snapshot->>'pricing_approved_by' is distinct from settings.approved_by::text or
  event.snapshot->>'pricing_approval_reference' is distinct from settings.approval_reference or
  (event.snapshot->>'pricing_created_at')::timestamptz is distinct from settings.created_at or
  event.snapshot->>'product_name' is distinct from product.name or event.snapshot->>'variant_name' is distinct from variant.name or
  event.snapshot->>'classification' is distinct from product.classification or
  event.snapshot->'requires_age_gate' is distinct from to_jsonb(product.requires_age_gate) or
  event.snapshot->'compliance_summary' is distinct from coalesce(to_jsonb(product.compliance_summary),'null'::jsonb) or
  event.snapshot->>'base_price_cents' is distinct from variant.price_cents::text or variant.currency<>'USD' then return null;end if;
 if p_tier is null then return jsonb_build_object('price_event_id',event.id,'tier_2',event.terms->'tier_2','tier_3',event.terms->'tier_3');end if;
 if p_tier not in('tier_2','tier_3') then return null;end if;
 terms:=event.terms->p_tier;
 if terms is null or terms='null'::jsonb then return null;end if;
 return terms||jsonb_build_object('price_event_id',event.id,'pricing_tier',p_tier);
exception when lock_not_available then raise exception 'fulfillment_pack_tier_busy' using errcode='40001';
end $fn$;
revoke all on function app_private.registered_pack_tier_price(uuid,uuid,text,boolean) from public,anon,authenticated,service_role;

-- Semantic metadata cannot silently invalidate a reviewed initial price.
-- Status/visibility/soft-delete safety changes remain possible; corrections need
-- a future reviewed price replacement, not edits to historical evidence.
create function app_private.protect_reviewed_pack_price_metadata()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if tg_table_name='products' then
  if exists(select 1 from app_private.fulfillment_pack_tier_price_events e
   join app_private.fulfillment_variant_packs p on p.variant_id=e.variant_id where p.product_id=old.id) and
   (new.name,new.classification,new.requires_age_gate,new.compliance_summary) is distinct from
   (old.name,old.classification,old.requires_age_gate,old.compliance_summary) then
   raise exception 'fulfillment_pack_tier_metadata_review_required' using errcode='23514';end if;
 elsif exists(select 1 from app_private.fulfillment_pack_tier_price_events where variant_id=old.id) and
  (new.name,new.currency,new.price_cents) is distinct from (old.name,old.currency,old.price_cents) then
  raise exception 'fulfillment_pack_tier_metadata_review_required' using errcode='23514';end if;
 return new;
end $fn$;
revoke all on function app_private.protect_reviewed_pack_price_metadata() from public,anon,authenticated,service_role;
create trigger protect_reviewed_pack_product before update on public.products
 for each row execute function app_private.protect_reviewed_pack_price_metadata();
create trigger protect_reviewed_pack_variant before update on public.product_variants
 for each row execute function app_private.protect_reviewed_pack_price_metadata();

create function app_private.bind_registered_pack_catalog_price()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare account public.bulk_buyer_accounts; terms jsonb;
begin
 if not new.active then return new;end if;
 if exists(select 1 from app_private.fulfillment_variant_packs where variant_id=new.variant_id) and
  (exists(select 1 from app_private.organization_pricing_settings where tenant_id=new.tenant_id and mode='organization_tier') or
   exists(select 1 from app_private.fulfillment_pack_tier_price_events where variant_id=new.variant_id)) then
  perform app_private.require_product_publication_authority(new.tenant_id);
  select * into account from public.bulk_buyer_accounts where id=new.account_id and tenant_id=new.tenant_id;
  terms:=app_private.registered_pack_tier_price(new.tenant_id,new.variant_id,account.pricing_tier,true);
  if account.pricing_tier is null or terms is null or
   (new.unit_price_cents,new.minimum_quantity,new.quantity_increment,new.maximum_quantity) is distinct from
   ((terms->>'unit_price_cents')::integer,(terms->>'minimum_quantity')::integer,
    (terms->>'quantity_increment')::integer,(terms->>'maximum_quantity')::integer) or new.price_tiers<>'[]'::jsonb then
   raise exception 'fulfillment_pack_tier_catalog_review_required' using errcode='23514';end if;
  new.pack_price_event_id:=(terms->>'price_event_id')::uuid;
 elsif new.pack_price_event_id is not null then
  raise exception 'fulfillment_pack_tier_catalog_review_required' using errcode='23514';
 end if;
 return new;
end $fn$;
revoke all on function app_private.bind_registered_pack_catalog_price() from public,anon,authenticated,service_role;
create trigger bind_registered_pack_catalog_price before insert or update on public.bulk_buyer_catalog
 for each row execute function app_private.bind_registered_pack_catalog_price();

-- Deferred because the reviewed publication transaction records its immutable
-- proof after visibility updates. Legacy activation cannot omit that proof.
create function app_private.check_registered_tier_publication()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare target_product uuid; publication app_private.fulfillment_product_publication_events; variant record; approved jsonb;
begin
 if new.status<>'active' or not new.public_visible or
  (old.status,old.public_visible) is not distinct from (new.status,new.public_visible) then return null;end if;
 if tg_table_name='products' then target_product:=new.id;else target_product:=new.product_id;end if;
 if not exists(select 1 from app_private.fulfillment_product_families f where f.product_id=target_product) or
  not exists(select 1 from app_private.organization_pricing_settings where tenant_id=new.tenant_id and mode='organization_tier') then return null;end if;
 select * into publication from app_private.fulfillment_product_publication_events e where e.product_id=target_product and e.owner_tenant_id=new.tenant_id;
 if publication.id is null or publication.snapshot->>'pricing_mode'<>'organization_tier' then
  raise exception 'fulfillment_pack_tier_publication_required' using errcode='23514';end if;
 for variant in select v.id from public.product_variants v where v.product_id=target_product loop
  approved:=app_private.registered_pack_tier_price(new.tenant_id,variant.id,null,false);
  if approved is null or not exists(select 1 from jsonb_array_elements(publication.snapshot->'packs') p
   where p->>'variant_id'=variant.id::text and p->'approved_pack_pricing'=approved) then
   raise exception 'fulfillment_pack_tier_publication_required' using errcode='23514';end if;
 end loop;
 return null;
end $fn$;
revoke all on function app_private.check_registered_tier_publication() from public,anon,authenticated,service_role;
create constraint trigger registered_tier_product_publication after update on public.products
 deferrable initially deferred for each row execute function app_private.check_registered_tier_publication();
create constraint trigger registered_tier_variant_publication after update on public.product_variants
 deferrable initially deferred for each row execute function app_private.check_registered_tier_publication();

-- POS still uses legacy ten-unit organization arithmetic. Reject unsupported
-- registered tier packages when quote lines are created, before an external
-- payment can start, and again when finalizing an older quote/sale.
create function app_private.guard_registered_pack_tier_pos()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if exists(select 1 from app_private.fulfillment_variant_packs p
  join public.product_variants v on v.id=p.variant_id where p.variant_id=new.variant_id and
   (exists(select 1 from app_private.organization_pricing_settings s where s.tenant_id=v.tenant_id and s.mode='organization_tier') or
    exists(select 1 from app_private.fulfillment_pack_tier_price_events e where e.variant_id=v.id))) then
  raise exception 'fulfillment_registered_pack_tier_purchase_only' using errcode='23514';end if;
 return new;
end $fn$;
revoke all on function app_private.guard_registered_pack_tier_pos() from public,anon,authenticated,service_role;
create trigger guard_registered_pack_tier_pos_quote before insert or update on public.pos_quote_lines
 for each row execute function app_private.guard_registered_pack_tier_pos();
create trigger guard_registered_pack_tier_pos_sale before insert or update on public.pos_sale_lines
 for each row execute function app_private.guard_registered_pack_tier_pos();

-- Refuse source drift rather than rewriting an unexpected routine body.
do $adapters$
declare target record; definition text; occurrences integer;
begin
 for target in select * from (values
 ('app_private.product_publication_snapshot(uuid,uuid,boolean)',$old0$if mode_value<>'standard' then raise exception 'fulfillment_publication_pack_pricing_unsupported' using errcode='23514'; end if;$old0$,$new0$-- Both approved bases are explicit. Registered tiers are reviewed below; no fallback.$new0$),
 ('app_private.product_publication_snapshot(uuid,uuid,boolean)',$old1$  packs:=packs||jsonb_build_array(jsonb_build_object('variant_id',variant.id,'sku',variant.sku,'units_per_pack',pack.units_per_pack,
   'price_cents',variant.price_cents,'currency',variant.currency,'status',variant.status,'public_visible',variant.public_visible,
   'updated_at',to_char(variant.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')));$old1$,$new1$  if mode_value='organization_tier' and app_private.registered_pack_tier_price(p_owner,variant.id,null,false) is null then
   raise exception 'fulfillment_publication_pack_pricing_unsupported' using errcode='23514';end if;
  packs:=packs||jsonb_build_array(jsonb_build_object('variant_id',variant.id,'sku',variant.sku,'units_per_pack',pack.units_per_pack,
   'price_cents',variant.price_cents,'currency',variant.currency,'status',variant.status,'public_visible',variant.public_visible,
   'updated_at',to_char(variant.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))||(case when mode_value='organization_tier' then
   jsonb_build_object('approved_pack_pricing',app_private.registered_pack_tier_price(p_owner,variant.id,null,false)) else '{}'::jsonb end));$new1$),
 ('public.read_bulk_buyer_portal(text,uuid)',$old2$variant.sku, catalog.unit_price_cents, catalog.minimum_quantity,
          catalog.quantity_increment, catalog.maximum_quantity,$old2$,$new2$variant.sku,
          case when pack_required then (pack_terms->>'unit_price_cents')::integer else catalog.unit_price_cents end as unit_price_cents,
          case when pack_required then (pack_terms->>'minimum_quantity')::integer else catalog.minimum_quantity end as minimum_quantity,
          case when pack_required then (pack_terms->>'quantity_increment')::integer else catalog.quantity_increment end as quantity_increment,
          case when pack_required then (pack_terms->>'maximum_quantity')::integer else catalog.maximum_quantity end as maximum_quantity,$new2$),
 ('public.read_bulk_buyer_portal(text,uuid)',$old3$case when uses_organization_pricing then
            case account.pricing_tier when 'tier_2' then tier_price.tier_2_individual_cents$old3$,$new3$case when uses_organization_pricing and not pack_required then
            case account.pricing_tier when 'tier_2' then tier_price.tier_2_individual_cents$new3$),
 ('public.read_bulk_buyer_portal(text,uuid)',$old4$case when uses_organization_pricing then
            case account.pricing_tier when 'tier_2' then tier_price.tier_2_kit_cents$old4$,$new4$case when uses_organization_pricing and not pack_required then
            case account.pricing_tier when 'tier_2' then tier_price.tier_2_kit_cents$new4$),
 ('public.read_bulk_buyer_portal(text,uuid)',$old5$where catalog.account_id = account.id and catalog.tenant_id = portal.tenant_id
          and catalog.active and (not uses_organization_pricing or tier_price.sku is not null)$old5$,$new5$cross join lateral (select exists(select 1 from app_private.fulfillment_variant_packs p where p.variant_id=variant.id)
           and (uses_organization_pricing or exists(select 1 from app_private.fulfillment_pack_tier_price_events e where e.variant_id=variant.id)) as pack_required) pack_mode
        cross join lateral (select case when pack_required then app_private.registered_pack_tier_price(account.tenant_id,variant.id,account.pricing_tier,false) else null end as pack_terms) resolved_pack
        where catalog.account_id = account.id and catalog.tenant_id = portal.tenant_id and catalog.active
          and ((not pack_required and (not uses_organization_pricing or tier_price.sku is not null)) or
           (pack_required and uses_organization_pricing and pack_terms is not null
            and catalog.pack_price_event_id=(pack_terms->>'price_event_id')::uuid and catalog.price_tiers='[]'::jsonb
            and (catalog.unit_price_cents,catalog.minimum_quantity,catalog.quantity_increment,catalog.maximum_quantity)=
             ((pack_terms->>'unit_price_cents')::integer,(pack_terms->>'minimum_quantity')::integer,
              (pack_terms->>'quantity_increment')::integer,(pack_terms->>'maximum_quantity')::integer)))$new5$),
 ('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)',$old6$  kit_price integer;$old6$,$new6$  kit_price integer;
  pack_terms jsonb;
  pack_required boolean;$new6$),
 ('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)',$old7$    kit_price := null;
    if uses_organization_pricing then
      select * into tier_price from public.pos_organization_tier_prices where tenant_id = account.tenant_id and sku = catalog_row.sku for share;
      if tier_price.sku is null then raise exception 'bulk_buyer_pricing_required' using errcode = '23514'; end if;
      line_price := case account.pricing_tier when 'tier_2' then tier_price.tier_2_individual_cents else tier_price.tier_3_individual_cents end;
      kit_price := case account.pricing_tier when 'tier_2' then tier_price.tier_2_kit_cents else tier_price.tier_3_kit_cents end;
    end if;$old7$,$new7$    kit_price := null;pack_terms:=null;
    pack_required:=exists(select 1 from app_private.fulfillment_variant_packs where variant_id=catalog_row.variant_id) and
     (uses_organization_pricing or exists(select 1 from app_private.fulfillment_pack_tier_price_events where variant_id=catalog_row.variant_id));
    if pack_required then
      pack_terms:=app_private.registered_pack_tier_price(account.tenant_id,catalog_row.variant_id,account.pricing_tier,true);
      if not uses_organization_pricing or account.pricing_tier is null or pack_terms is null or
       catalog_row.pack_price_event_id is distinct from (pack_terms->>'price_event_id')::uuid or catalog_row.price_tiers<>'[]'::jsonb or
       (catalog_row.unit_price_cents,catalog_row.minimum_quantity,catalog_row.quantity_increment,catalog_row.maximum_quantity) is distinct from
        ((pack_terms->>'unit_price_cents')::integer,(pack_terms->>'minimum_quantity')::integer,
         (pack_terms->>'quantity_increment')::integer,(pack_terms->>'maximum_quantity')::integer) then
        raise exception 'bulk_buyer_pricing_required' using errcode='23514';end if;
      line_price:=(pack_terms->>'unit_price_cents')::integer;
    elsif uses_organization_pricing then
      select * into tier_price from public.pos_organization_tier_prices where tenant_id = account.tenant_id and sku = catalog_row.sku for share;
      if tier_price.sku is null then raise exception 'bulk_buyer_pricing_required' using errcode = '23514'; end if;
      line_price := case account.pricing_tier when 'tier_2' then tier_price.tier_2_individual_cents else tier_price.tier_3_individual_cents end;
      kit_price := case account.pricing_tier when 'tier_2' then tier_price.tier_2_kit_cents else tier_price.tier_3_kit_cents end;
    end if;$new7$),
 ('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)',$old8$'quantity', line_quantity, 'unit_price_cents', line_price, 'total_cents', line_total
    ));$old8$,$new8$'quantity', line_quantity, 'unit_price_cents', line_price, 'total_cents', line_total
    )||(case when pack_terms is not null then jsonb_build_object('pricing_basis','registered_pack_tier',
     'pack_price_event_id',pack_terms->>'price_event_id','pricing_tier',account.pricing_tier) else '{}'::jsonb end));$new8$)
 ) entries(signature,old_text,new_text) loop
  definition:=pg_get_functiondef(target.signature::regprocedure);
  occurrences:=(length(definition)-length(replace(definition,target.old_text,'')))/length(target.old_text);
  if occurrences<>1 then raise exception 'registered_pack_pricing_source_drift: %',target.signature;end if;
  execute replace(definition,target.old_text,target.new_text);
 end loop;
end $adapters$;
commit;

