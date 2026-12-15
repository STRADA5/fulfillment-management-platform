-- LOCAL ONLY. New exact hosted approval, backup/restore and ACL review required.
-- New immutable pack designation; existing packs retain their old sale semantics.
begin;
alter table app_private.fulfillment_variant_packs add column inventory_only boolean not null default false;

create function app_private.guard_inventory_only_pack()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare variant public.product_variants;
begin
 if tg_table_name='fulfillment_variant_packs' then
  if not new.inventory_only then return new;end if;
  select * into variant from public.product_variants where id=new.variant_id;
  if variant.id is null or variant.status<>'hidden' or variant.public_visible or variant.price_cents<>0 or
   exists(select 1 from app_private.fulfillment_pack_tier_price_events where variant_id=new.variant_id) or
   exists(select 1 from public.bulk_buyer_catalog where variant_id=new.variant_id) then
   raise exception 'fulfillment_inventory_only_hidden_unpriced_required' using errcode='23514';end if;
 elsif tg_table_name='product_variants' then
  if exists(select 1 from app_private.fulfillment_variant_packs where variant_id=new.id and inventory_only) and
   (new.status not in('hidden','archived') or new.public_visible or new.price_cents<>0) then
   raise exception 'fulfillment_inventory_only_not_for_sale' using errcode='23514';end if;
 elsif exists(select 1 from app_private.fulfillment_variant_packs where variant_id=new.variant_id and inventory_only) then
  raise exception 'fulfillment_inventory_only_not_for_sale' using errcode='23514';
 end if;
 -- Also protect the physical stock source, even if a malformed legacy line
 -- supplies a different sale SKU or no variant at all for this batch.
 if tg_table_name in('bulk_buyer_catalog','order_items','pos_quote_lines','pos_sale_lines') then
  if exists(select 1 from public.batches b join app_private.fulfillment_variant_packs p on p.variant_id=b.variant_id
   where b.id=new.batch_id and p.inventory_only) then
   raise exception 'fulfillment_inventory_only_stock_not_for_sale' using errcode='23514';end if;
 end if;
 return new;
end $fn$;
revoke all on function app_private.guard_inventory_only_pack() from public,anon,authenticated,service_role;
create trigger guard_inventory_only_pack_definition before insert on app_private.fulfillment_variant_packs
 for each row execute function app_private.guard_inventory_only_pack();
create trigger guard_inventory_only_pack_variant before update on public.product_variants
 for each row execute function app_private.guard_inventory_only_pack();
create trigger guard_inventory_only_pack_price before insert on app_private.fulfillment_pack_tier_price_events
 for each row execute function app_private.guard_inventory_only_pack();
create trigger guard_inventory_only_pack_catalog before insert or update on public.bulk_buyer_catalog
 for each row execute function app_private.guard_inventory_only_pack();
create trigger guard_inventory_only_pack_order before insert or update on public.order_items
 for each row execute function app_private.guard_inventory_only_pack();
create trigger guard_inventory_only_pack_quote before insert or update on public.pos_quote_lines
 for each row execute function app_private.guard_inventory_only_pack();
create trigger guard_inventory_only_pack_sale before insert or update on public.pos_sale_lines
 for each row execute function app_private.guard_inventory_only_pack();

-- Checked edits preserve old signatures, actor checks, request payloads and
-- exact old JSON for callers which do not declare inventory-only packs.
do $adapters$
declare target record; definition text; occurrences integer;
begin
 for target in select * from (values
 ('public.create_fulfillment_product_draft(uuid,jsonb,uuid)',$old1$    if jsonb_typeof(item)<>'object' or not (item ?& array['units_per_pack','price_cents']) or
      item-array['units_per_pack','price_cents']<>'{}'::jsonb or
      jsonb_typeof(item->'units_per_pack')<>'number' or (item->>'units_per_pack') !~ '^(1|6|10|12)$' or
      jsonb_typeof(item->'price_cents')<>'number' or (item->>'price_cents') !~ '^(0|[1-9][0-9]{0,9})$' then$old1$,$new1$    if jsonb_typeof(item)<>'object' or
      item-array['units_per_pack','price_cents','inventory_only']<>'{}'::jsonb or
      jsonb_typeof(item->'units_per_pack') is distinct from 'number' or (item->>'units_per_pack') !~ '^(1|6|10|12)$' or
      (item ? 'inventory_only' and jsonb_typeof(item->'inventory_only') is distinct from 'boolean') or
      (case when item->'inventory_only'='true'::jsonb then item ? 'price_cents'
       else not(item ? 'price_cents') or jsonb_typeof(item->'price_cents') is distinct from 'number' or
        (item->>'price_cents') !~ '^(0|[1-9][0-9]{0,9})$' end) then$new1$),
 ('public.create_fulfillment_product_draft(uuid,jsonb,uuid)',$old2$pack_size:=(item->>'units_per_pack')::integer; price:=(item->>'price_cents')::integer;$old2$,$new2$pack_size:=(item->>'units_per_pack')::integer;
    -- Zero is a storage placeholder, never a supplied or approved sale price.
    price:=case when item->'inventory_only'='true'::jsonb then 0 else (item->>'price_cents')::integer end;$new2$),
 ('public.create_fulfillment_product_draft(uuid,jsonb,uuid)',$old3$insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by)
      values(variant_id,product_id,pack_size,sku_value,actor);$old3$,$new3$insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by,inventory_only)
      values(variant_id,product_id,pack_size,sku_value,actor,coalesce((item->>'inventory_only')::boolean,false));$new3$),
 ('public.create_fulfillment_product_draft(uuid,jsonb,uuid)',$old4$'units_per_pack',pack_size,'name',label_value,'price_cents',price,'currency','USD','status','hidden'));$old4$,$new4$'units_per_pack',pack_size,'name',label_value,'price_cents',price,'currency','USD','status','hidden')||
      case when item->'inventory_only'='true'::jsonb then '{"inventory_only":true}'::jsonb else '{}'::jsonb end);$new4$),
 ('public.read_fulfillment_product_setup(uuid,integer)',$old5$'status',v.status) order by vp.units_per_pack)$old5$,$new5$'status',v.status)||case when vp.inventory_only then '{"inventory_only":true}'::jsonb else '{}'::jsonb end order by vp.units_per_pack)$new5$),
 ('app_private.pack_tier_price_snapshot(uuid,uuid,boolean)',$old6$if product.id is null or variant.id is null or family.product_id is null or variant.product_id<>product.id or$old6$,$new6$if pack.inventory_only then raise exception 'fulfillment_inventory_only_not_for_sale' using errcode='23514';end if;
 if product.id is null or variant.id is null or family.product_id is null or variant.product_id<>product.id or$new6$),
 ('app_private.registered_pack_tier_price(uuid,uuid,text,boolean)',$old7$if pack.variant_id is null then return null;end if;$old7$,$new7$if pack.variant_id is null or pack.inventory_only then return null;end if;$new7$),
 ('public.mark_fulfillment_product_catalog_ready(uuid,uuid,jsonb,jsonb,uuid)',$old8$update public.product_variants set status='active',public_visible=true where product_id=p_product and tenant_id=p_owner;$old8$,$new8$update public.product_variants v set status='active',public_visible=true where product_id=p_product and tenant_id=p_owner
  and not exists(select 1 from app_private.fulfillment_variant_packs p where p.variant_id=v.id and p.inventory_only);$new8$),
 ('app_private.check_registered_tier_publication()',$old9$for variant in select v.id from public.product_variants v where v.product_id=target_product loop$old9$,$new9$for variant in select v.id from public.product_variants v where v.product_id=target_product
  and not exists(select 1 from app_private.fulfillment_variant_packs p where p.variant_id=v.id and p.inventory_only) loop$new9$)
 ) as edits(signature,old_text,new_text) loop
  definition:=pg_get_functiondef(target.signature::regprocedure);
  occurrences:=(length(definition)-length(replace(definition,target.old_text,'')))/length(target.old_text);
  if occurrences<>1 then raise exception 'inventory_pack_source_drift: %',target.signature;end if;
  execute replace(definition,target.old_text,target.new_text);
 end loop;
end $adapters$;

create or replace function app_private.product_publication_snapshot(p_owner uuid,p_product uuid,p_write boolean)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare product public.products; variant public.product_variants; family app_private.fulfillment_product_families;
 pack app_private.fulfillment_variant_packs; mode_value text; packs jsonb:='[]'; actor uuid;
 inventory_policy boolean; sale_count integer:=0; data jsonb; approved jsonb;
begin
 actor:=app_private.require_product_publication_authority(p_owner);
 select mode into mode_value from app_private.organization_pricing_settings where tenant_id=p_owner for share nowait;
 if mode_value is null then raise exception 'pos_pricing_setup_required' using errcode='23514';end if;
 if p_write then select * into product from public.products where id=p_product and tenant_id=p_owner for update nowait;
 else select * into product from public.products where id=p_product and tenant_id=p_owner for share nowait;end if;
 select * into family from app_private.fulfillment_product_families where product_id=p_product and tenant_id=p_owner;
 if product.id is null or family.product_id is null or product.deleted_at is not null or product.status<>'draft' or product.public_visible then
  raise exception 'fulfillment_publication_initial_draft_required' using errcode='23514';end if;
 if p_write then perform 1 from public.product_variants where product_id=p_product order by id for update nowait;
 else perform 1 from public.product_variants where product_id=p_product order by id for share nowait;end if;
 select exists(select 1 from app_private.fulfillment_variant_packs where product_id=p_product and inventory_only) into inventory_policy;
 for variant in select * from public.product_variants where product_id=p_product order by id loop
  select * into pack from app_private.fulfillment_variant_packs where variant_id=variant.id and product_id=p_product;
  if pack.variant_id is null or variant.tenant_id<>p_owner or variant.deleted_at is not null or variant.status<>'hidden' or variant.public_visible or
   variant.currency<>'USD' or (pack.inventory_only and variant.price_cents<>0) or
   (not pack.inventory_only and variant.price_cents not between 1 and 100000000) or
   variant.sku is distinct from pack.sku or variant.sku is distinct from (family.family_code||(case when pack.units_per_pack=1 then '-S1' else '-K'||pack.units_per_pack::text end)) then
   raise exception 'fulfillment_publication_pack_review_required' using errcode='23514';end if;
  if not pack.inventory_only then sale_count:=sale_count+1;end if;
  data:=jsonb_build_object('variant_id',variant.id,'sku',variant.sku,'units_per_pack',pack.units_per_pack,
   'price_cents',variant.price_cents,'currency',variant.currency,'status',variant.status,'public_visible',variant.public_visible,
   'updated_at',to_char(variant.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
  if inventory_policy then data:=data||jsonb_build_object('inventory_only',pack.inventory_only);end if;
  if mode_value='organization_tier' and not pack.inventory_only then
   approved:=app_private.registered_pack_tier_price(p_owner,variant.id,null,false);
   if approved is null then raise exception 'fulfillment_publication_pack_pricing_unsupported' using errcode='23514';end if;
   data:=data||jsonb_build_object('approved_pack_pricing',approved);
  end if;
  packs:=packs||jsonb_build_array(data);
 end loop;
 if jsonb_array_length(packs) not between 1 and 4 or sale_count=0 or
  exists(select 1 from public.bulk_buyer_catalog where tenant_id=p_owner and variant_id in(select id from public.product_variants where product_id=p_product)) then
  raise exception 'fulfillment_publication_initial_draft_required' using errcode='23514';end if;
 perform app_private.require_product_publication_authority(p_owner);
 return jsonb_build_object('owner_tenant_id',p_owner,'product_id',p_product,'name',product.name,'family_code',family.family_code,
  'classification',product.classification,'requires_age_gate',product.requires_age_gate,'compliance_summary',product.compliance_summary,
  'status',product.status,'public_visible',product.public_visible,'pricing_mode',mode_value,
  'product_updated_at',to_char(product.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'packs',packs);
exception when lock_not_available then raise exception 'fulfillment_publication_busy' using errcode='40001';
end $fn$;
revoke all on function app_private.product_publication_snapshot(uuid,uuid,boolean) from public,anon,authenticated,service_role;

-- The mixed product may activate only with proof which explicitly reviews both
-- sale and inventory-only packs. Never turn an unpriced pack into a free item.
create function app_private.check_inventory_only_publication()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare publication app_private.fulfillment_product_publication_events; pack record;
begin
 if new.status<>'active' or not new.public_visible or
  (old.status,old.public_visible) is not distinct from (new.status,new.public_visible) or
  not exists(select 1 from app_private.fulfillment_variant_packs where product_id=new.id and inventory_only) then return null;end if;
 select * into publication from app_private.fulfillment_product_publication_events where product_id=new.id and owner_tenant_id=new.tenant_id;
 if publication.id is null then raise exception 'fulfillment_inventory_publication_review_required' using errcode='23514';end if;
 for pack in select p.*,v.status,v.public_visible,v.price_cents from app_private.fulfillment_variant_packs p
  join public.product_variants v on v.id=p.variant_id where p.product_id=new.id loop
  if not exists(select 1 from jsonb_array_elements(publication.snapshot->'packs') item
   where item->>'variant_id'=pack.variant_id::text and item->'inventory_only'=to_jsonb(pack.inventory_only)) or
   (pack.inventory_only and (pack.status<>'hidden' or pack.public_visible or pack.price_cents<>0)) or
   (not pack.inventory_only and (pack.status<>'active' or not pack.public_visible)) then
   raise exception 'fulfillment_inventory_publication_review_required' using errcode='23514';end if;
 end loop;
 return null;
end $fn$;
revoke all on function app_private.check_inventory_only_publication() from public,anon,authenticated,service_role;
create constraint trigger inventory_only_product_publication after update on public.products
 deferrable initially deferred for each row execute function app_private.check_inventory_only_publication();
commit;
