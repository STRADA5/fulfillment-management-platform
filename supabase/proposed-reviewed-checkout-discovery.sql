-- Reviewed read-only checkout discovery. No policy activation, stock, order,
-- account, payment or staff-membership writes. Existing actor/account gates apply.
begin;
create schema if not exists app_mixed_kit_api;
revoke all on schema app_mixed_kit_api from public,anon,service_role;
grant usage on schema app_mixed_kit_api to authenticated;
create function app_private.read_mixed_kit_cart_discovery(p_account uuid,p_after uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();account public.bulk_buyer_accounts;
 event app_private.mixed_kit_policy_events;source jsonb;binding jsonb;policy jsonb;base jsonb;portal jsonb;
 portal_slug text;pricing_mode text;page jsonb;entry jsonb;resolved jsonb;proof jsonb;item jsonb;pack jsonb;
 catalog public.bulk_buyer_catalog;items jsonb:='[]';cursor_id uuid;
begin
 account:=app_private.lock_customer_order_intent_account(p_account);
 base:=jsonb_build_object('account_id',account.id,'actor_user_id',actor,'read_only',true,'order_ready',false,'after',p_after);
 -- Serialize against review/revocation through the same account lock. A
 -- withdrawn/stale scoped account must never look like no policy history.
 select * into event from app_private.mixed_kit_policy_events where account_id=account.id order by policy_version desc limit 1 for share nowait;
 if event.id is null then return base||jsonb_build_object('status','not_scoped');end if;
 if event.decision='revoked' then return base||jsonb_build_object('status','policy_unavailable','reason','revoked');end if;
 perform app_private.require_buyer_commerce_account(account);
 source:=app_private.buyer_source_target_context(account.tenant_id,account.fulfillment_location_id);
 select slug into portal_slug from public.bulk_buyer_portals where tenant_id=account.tenant_id and enabled for share nowait;
 select mode into pricing_mode from app_private.organization_pricing_settings where tenant_id=account.tenant_id for share nowait;
 if portal_slug is null or pricing_mode is distinct from 'organization_tier' then raise exception 'mixed_cart_context_unavailable' using errcode='23514';end if;
 binding:=jsonb_build_object('context',jsonb_build_object('owner_tenant_id',account.tenant_id,'account_id',account.id,'source_location_id',account.fulfillment_location_id,
   'account_version',app_private.buyer_setup_context_version('bulk_buyer_accounts',account.id::text),'source_version',source->'versions'->>'location'),
  'dependencies',jsonb_build_object('owner_version',app_private.buyer_setup_context_version('tenants',account.tenant_id::text),
   'portal_version',app_private.buyer_setup_context_version('bulk_buyer_portals',account.tenant_id::text),
   'pricing_version',app_private.buyer_setup_context_version('organization_pricing_settings',account.tenant_id::text),'source_context',source));
 if event.binding is distinct from binding then return base||jsonb_build_object('status','policy_unavailable','reason','review_required');end if;
 policy:=(binding->'context')||jsonb_build_object('policy_id',event.id,'policy_version',event.policy_version::text,
  'kind','mixed_kit_minimum_v1','minimum_total_kits',1,'additional_kit_increment',1,'eligible_pack_sizes',jsonb_build_array(6,10,12));
 portal:=public.read_bulk_buyer_portal(portal_slug,account.id);
 if portal->>'status' is distinct from 'ready' or portal->'account'->>'id' is distinct from account.id::text then raise exception 'mixed_cart_context_unavailable' using errcode='23514';end if;
 -- Page size10 is a read bound, not a business order maximum. Preserve distinct
 -- lots, even for the same variant; a cart still selects at most one lot/variant.
 select coalesce(jsonb_agg(to_jsonb(candidate) order by candidate.id),'[]'::jsonb) into page from (
  select c.id,c.variant_id,c.batch_id from jsonb_array_elements(portal->'catalog') j
  join public.bulk_buyer_catalog c on c.id=(j->>'id')::uuid and c.account_id=account.id and c.tenant_id=account.tenant_id and c.active
  join app_private.fulfillment_variant_packs p on p.variant_id=c.variant_id and p.units_per_pack in(6,10,12)
  where (p_after is null or c.id>p_after) and (j->>'quantity_available')::integer>=1 and (j->>'maximum_quantity')::integer>=1
   and (j->>'minimum_quantity')::integer=1 and (j->>'quantity_increment')::integer=1 and c.price_tiers='[]'::jsonb
   and j->'individual_cents'='null'::jsonb and j->'kit_cents'='null'::jsonb
  order by c.id limit 11
 ) candidate;
 if jsonb_array_length(page)>10 then cursor_id:=(page->9->>'id')::uuid;page:=page-10;end if;
 -- Reuse the exact canonical lock phase, without rebuilding the full portal
 -- once per lot. Lock evidence is not availability: the final canonical
 -- projection below remains mandatory. Do not swallow denial as empty.
 -- Validate in variant/batch order, independently of display/cursor order.
 for entry in select value from jsonb_array_elements(page) order by value->>'variant_id',value->>'batch_id' loop
  resolved:=app_private.lock_buyer_mixed_kit_account_context(account.id,jsonb_build_array(jsonb_build_object('variant_id',entry->'variant_id','batch_id',entry->'batch_id','quantity',1)));
  if jsonb_build_object('context',resolved->'context','dependencies',resolved->'dependencies') is distinct from binding then raise exception 'mixed_cart_context_changed' using errcode='40001';end if;
 end loop;
 -- Re-read the existing quality/expiry/available-package projection after all
 -- chosen batch/balance locks; no stock or price update is performed here.
 portal:=public.read_bulk_buyer_portal(portal_slug,account.id);
 if portal->>'status' is distinct from 'ready' or portal->'account'->>'id' is distinct from account.id::text then raise exception 'mixed_cart_context_changed' using errcode='40001';end if;
 for entry in select value from jsonb_array_elements(page) order by value->>'id' loop
  select value into item from jsonb_array_elements(portal->'catalog') where value->>'id'=entry->>'id';
  select * into catalog from public.bulk_buyer_catalog where id=(entry->>'id')::uuid and account_id=account.id;
  select jsonb_build_object('product_id',p.product_id,'units_per_pack',p.units_per_pack) into pack from app_private.fulfillment_variant_packs p where p.variant_id=catalog.variant_id;
  if item is null or item->'individual_cents' is distinct from 'null'::jsonb or item->'kit_cents' is distinct from 'null'::jsonb or
   (item->>'quantity_available')::integer<1 or (item->>'maximum_quantity')::integer<1 or
   (item->>'minimum_quantity')::integer<>1 or (item->>'quantity_increment')::integer<>1 then raise exception 'mixed_cart_context_changed' using errcode='40001';end if;
  items:=items||jsonb_build_array(jsonb_build_object('id',catalog.id,'variant_id',catalog.variant_id,'batch_id',catalog.batch_id,
   'product_id',pack->'product_id','units_per_pack',pack->'units_per_pack','pack_price_event_id',catalog.pack_price_event_id,'catalog_version',catalog.version,
   'product_name',item->'product_name','variant_name',item->'variant_name','sku',item->'sku','unit_price_cents',item->'unit_price_cents',
   'minimum_quantity',item->'minimum_quantity','quantity_increment',item->'quantity_increment','maximum_quantity',item->'maximum_quantity',
   'quantity_available',item->'quantity_available','image_url',item->'image_url')||
   case when item ? 'customer_specification' then jsonb_build_object('customer_specification',item->'customer_specification') else '{}'::jsonb end);
 end loop;
 perform app_private.require_buyer_commerce_account(account);
 return base||jsonb_build_object('status','mixed_cart_context','package_scope','reviewed_mixed_kits_only','portal',portal->'portal','account',portal->'account',
  'record',jsonb_build_object('policy',policy,'binding',binding),'catalog',items,'next_cursor',cursor_id);
exception when lock_not_available then raise exception 'mixed_cart_busy' using errcode='40001';
end $$;
revoke all on function app_private.read_mixed_kit_cart_discovery(uuid,uuid) from public,anon,authenticated,service_role;

-- Narrow non-exposed privileged boundary; no usage/table grants on app_private.
create function app_mixed_kit_api.discover_cart(p_account uuid,p_after uuid)
returns jsonb language plpgsql security definer set search_path='' as $$begin
 perform app_private.require_customer_portal_actor();
 perform app_private.lock_customer_order_intent_account(p_account);
 return app_private.read_mixed_kit_cart_discovery(p_account,p_after);
end $$;
revoke all on function app_mixed_kit_api.discover_cart(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function app_mixed_kit_api.discover_cart(uuid,uuid) to authenticated;
create function public.read_mixed_kit_cart(p_account uuid,p_after uuid default null)
returns jsonb language sql security invoker set search_path='' as $$select app_mixed_kit_api.discover_cart(p_account,p_after);$$;
revoke all on function public.read_mixed_kit_cart(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_mixed_kit_cart(uuid,uuid) to authenticated;
notify pgrst, 'reload schema';
commit;

