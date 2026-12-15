-- UNPROMOTED LOCAL PROPOSAL. No policy activation, exposed RPC or new grants.
-- Read current actor/account/source/catalog/stock context under canonical locks.
-- A future trusted gateway must bind this full document to reviewed policy and
-- recheck it during original-key order registration/confirmation. Not checkout.
begin;
-- Internal lock phase only: never proof of availability or order eligibility.
-- Both readers must project the canonical portal AFTER these locks.
create function app_private.lock_buyer_mixed_kit_account_context(p_account uuid,p_lines jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();account public.bulk_buyer_accounts;
 portal_slug text;pricing_mode text;source_context jsonb;entry jsonb;field text;
 catalog_row public.bulk_buyer_catalog;pack app_private.fulfillment_variant_packs;terms jsonb;
 canonical_lines jsonb:='[]';evidence jsonb:='[]';seen uuid[]:='{}';amount numeric;
 account_generation text;source_generation text;dependencies jsonb;
begin
 if p_account is null or jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'mixed_kit_context_input_invalid' using errcode='22023';end if;
 if jsonb_array_length(p_lines) not between 1 and 50 then raise exception 'mixed_kit_context_input_invalid' using errcode='22023';end if;
 for entry in select value from jsonb_array_elements(p_lines) loop
  if jsonb_typeof(entry) is distinct from 'object' then raise exception 'mixed_kit_context_input_invalid' using errcode='22023';end if;
  if not(entry ?& array['variant_id','batch_id','quantity']) or entry-array['variant_id','batch_id','quantity']<>'{}'::jsonb then raise exception 'mixed_kit_context_input_invalid' using errcode='22023';end if;
  foreach field in array array['variant_id','batch_id'] loop
   if jsonb_typeof(entry->field) is distinct from 'string' or entry->>field !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then raise exception 'mixed_kit_context_input_invalid' using errcode='22023';end if;
   entry:=jsonb_set(entry,array[field],to_jsonb(lower(entry->>field)));
  end loop;
  if jsonb_typeof(entry->'quantity') is distinct from 'number' then raise exception 'mixed_kit_context_input_invalid' using errcode='22023';end if;
  amount:=(entry->>'quantity')::numeric;
  if amount not between 1 and 100000 or trunc(amount)<>amount or (entry->>'variant_id')::uuid=any(seen) then raise exception 'mixed_kit_context_input_invalid' using errcode='22023';end if;
  seen:=array_append(seen,(entry->>'variant_id')::uuid);canonical_lines:=canonical_lines||jsonb_build_array(entry);
 end loop;
 account:=app_private.lock_customer_order_intent_account(p_account);
 perform app_private.require_buyer_commerce_account(account);
 source_context:=app_private.buyer_source_target_context(account.tenant_id,account.fulfillment_location_id);
 select slug into portal_slug from public.bulk_buyer_portals where tenant_id=account.tenant_id and enabled for share nowait;
 select mode into pricing_mode from app_private.organization_pricing_settings where tenant_id=account.tenant_id for share nowait;
 if portal_slug is null or pricing_mode is distinct from 'organization_tier' then raise exception 'mixed_kit_context_catalog_unavailable' using errcode='23514';end if;
 account_generation:=app_private.buyer_setup_context_version('bulk_buyer_accounts',account.id::text);
 source_generation:=source_context->'versions'->>'location';
 dependencies:=jsonb_build_object('owner_version',app_private.buyer_setup_context_version('tenants',account.tenant_id::text),
  'portal_version',app_private.buyer_setup_context_version('bulk_buyer_portals',account.tenant_id::text),
  'pricing_version',app_private.buyer_setup_context_version('organization_pricing_settings',account.tenant_id::text),'source_context',source_context);
 -- Stable lock order; NOWAIT returns uncertainty rather than skipping stock or
 -- silently selecting another source. No catalog/price/stock rows are changed.
 for entry in select value from jsonb_array_elements(canonical_lines) order by (value->>'variant_id')::uuid loop
  select * into catalog_row from public.bulk_buyer_catalog where account_id=account.id and tenant_id=account.tenant_id
   and variant_id=(entry->>'variant_id')::uuid and batch_id=(entry->>'batch_id')::uuid and active for share nowait;
  if catalog_row.id is null then raise exception 'mixed_kit_context_catalog_unavailable' using errcode='23514';end if;
  select * into pack from app_private.fulfillment_variant_packs where variant_id=catalog_row.variant_id for share nowait;
  if pack.variant_id is null or pack.units_per_pack not in(6,10,12) then raise exception 'mixed_kit_context_package_unavailable' using errcode='23514';end if;
  terms:=app_private.registered_pack_tier_price(account.tenant_id,catalog_row.variant_id,account.pricing_tier,true);
  if terms is null or catalog_row.pack_price_event_id is distinct from (terms->>'price_event_id')::uuid or
   catalog_row.price_tiers<>'[]'::jsonb or
   (catalog_row.unit_price_cents,catalog_row.minimum_quantity,catalog_row.quantity_increment,catalog_row.maximum_quantity) is distinct from
    ((terms->>'unit_price_cents')::integer,(terms->>'minimum_quantity')::integer,(terms->>'quantity_increment')::integer,(terms->>'maximum_quantity')::integer) or
   catalog_row.minimum_quantity<>1 or catalog_row.quantity_increment<>1 then
   raise exception 'mixed_kit_context_terms_review_required' using errcode='23514';end if;
  perform 1 from public.batches where id=catalog_row.batch_id and tenant_id=account.tenant_id and variant_id=catalog_row.variant_id
   and product_id=pack.product_id for share nowait;
  if not found then raise exception 'mixed_kit_context_stock_unavailable' using errcode='23514';end if;
  perform 1 from public.fulfillment_stock_balances where stock_owner_tenant_id=account.tenant_id and location_id=account.fulfillment_location_id
   and custodian_provider_id is not distinct from (source_context->>'provider_id')::uuid and batch_id=catalog_row.batch_id for share nowait;
  if not found then raise exception 'mixed_kit_context_stock_unavailable' using errcode='23514';end if;
 end loop;
 for entry in select value from jsonb_array_elements(canonical_lines) loop
  select * into catalog_row from public.bulk_buyer_catalog where account_id=account.id and variant_id=(entry->>'variant_id')::uuid and batch_id=(entry->>'batch_id')::uuid;
  select * into pack from app_private.fulfillment_variant_packs where variant_id=catalog_row.variant_id;
  evidence:=evidence||jsonb_build_array(jsonb_build_object('owner_tenant_id',account.tenant_id,'account_id',account.id,'source_location_id',account.fulfillment_location_id,
   'variant_id',catalog_row.variant_id,'batch_id',catalog_row.batch_id,'product_id',pack.product_id,'units_per_pack',pack.units_per_pack,'pack_price_event_id',catalog_row.pack_price_event_id));
 end loop;
 perform app_private.require_buyer_commerce_account(account);
 return jsonb_build_object('status','context_locked','portal_slug',portal_slug,'read_only',true,'order_ready',false,'actor_user_id',actor,'account_id',account.id,
  'context',jsonb_build_object('owner_tenant_id',account.tenant_id,'account_id',account.id,'source_location_id',account.fulfillment_location_id,
   'account_version',account_generation,'source_version',source_generation),'dependencies',dependencies,'lines',canonical_lines,'catalog',evidence);
exception when lock_not_available then raise exception 'mixed_kit_context_busy' using errcode='40001';
end $$;
revoke all on function app_private.lock_buyer_mixed_kit_account_context(uuid,jsonb) from public,anon,authenticated,service_role;

create function app_private.read_buyer_mixed_kit_account_context(p_account uuid,p_lines jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare locked jsonb;portal jsonb;entry jsonb;item jsonb;
begin
 locked:=app_private.lock_buyer_mixed_kit_account_context(p_account,p_lines);
 -- Preserve the full current published/quality/expiry/available-package
 -- projection and approved maximums. Lock evidence alone is NOT availability.
 portal:=public.read_bulk_buyer_portal(locked->>'portal_slug',p_account);
 if portal->>'status' is distinct from 'ready' or portal->'account'->>'id' is distinct from p_account::text then raise exception 'mixed_kit_context_catalog_unavailable' using errcode='23514';end if;
 for entry in select value from jsonb_array_elements(locked->'lines') loop
  select value into item from jsonb_array_elements(portal->'catalog') where value->>'variant_id'=entry->>'variant_id' and value->>'batch_id'=entry->>'batch_id';
  if item is null or item->'individual_cents' is distinct from 'null'::jsonb or item->'kit_cents' is distinct from 'null'::jsonb or
   (entry->>'quantity')::integer>least((item->>'maximum_quantity')::integer,(item->>'quantity_available')::integer) then
   raise exception 'mixed_kit_context_stock_unavailable' using errcode='23514';end if;
 end loop;
 perform app_private.require_buyer_commerce_account((select a from public.bulk_buyer_accounts a where a.id=p_account));
 return (locked-'portal_slug')||jsonb_build_object('status','context_resolved');
exception when lock_not_available then raise exception 'mixed_kit_context_busy' using errcode='40001';
end $$;
revoke all on function app_private.read_buyer_mixed_kit_account_context(uuid,jsonb) from public,anon,authenticated,service_role;
commit;
