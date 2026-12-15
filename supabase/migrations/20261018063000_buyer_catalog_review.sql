-- LOCAL ONLY. Separate exact hosted approval, compatibility and recovery review.
-- Read-only registered-pack review foundation. This does not assign a catalog,
-- approve prices, reserve stock or implement a saved confirmation/retry receipt.
begin;
create function public.read_fulfillment_buyer_catalog_review(p_owner uuid,p_account uuid,p_variant uuid,p_batch uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner);
 account public.bulk_buyer_accounts; customer public.customers; location public.fulfillment_locations;
 settings app_private.organization_pricing_settings; product public.products; variant public.product_variants;
 pack app_private.fulfillment_variant_packs; family app_private.fulfillment_product_families;
 batch public.batches; balance public.fulfillment_stock_balances; existing public.bulk_buyer_catalog;
 receipt app_private.fulfillment_package_receipts; output app_private.fulfillment_package_repack_outputs;
 conversion app_private.fulfillment_package_repack_events; quality_id uuid; parent_generation text;
 approved jsonb; origin text; parent_id uuid;
begin
 if p_owner is null or p_account is null or p_variant is null or p_batch is null then
  raise exception 'fulfillment_catalog_review_input_invalid' using errcode='22023';end if;
 -- NOWAIT throughout: never wait in the reverse order of checkout, repacking
 -- or safety changes, and never return a partial/stale read after a busy row.
 select * into settings from app_private.organization_pricing_settings where tenant_id=p_owner for share nowait;
 if settings.tenant_id is null then raise exception 'pos_pricing_setup_required' using errcode='23514';end if;
 select * into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for share nowait;
 if account.id is null then raise exception 'fulfillment_catalog_review_account_denied' using errcode='42501';end if;
 select * into customer from public.customers where id=account.customer_id and tenant_id=p_owner for share nowait;
 if not account.active or account.currency<>'USD' or account.fulfillment_location_id is null or
  customer.id is null or customer.status<>'active' or customer.deleted_at is not null then
  raise exception 'fulfillment_catalog_review_account_unavailable' using errcode='23514';end if;
 select * into location from public.fulfillment_locations where id=account.fulfillment_location_id for share nowait;
 perform app_private.validate_fulfillment_stock_location(p_owner,location.provider_id,account.fulfillment_location_id);
 select * into pack from app_private.fulfillment_variant_packs where variant_id=p_variant;
 select * into product from public.products where id=pack.product_id and tenant_id=p_owner for share nowait;
 select * into variant from public.product_variants where id=p_variant and tenant_id=p_owner for share nowait;
 select * into family from app_private.fulfillment_product_families where product_id=product.id and tenant_id=p_owner;
 if pack.variant_id is null or pack.inventory_only or product.id is null or family.product_id is null or variant.id is null or
  variant.product_id<>product.id or product.deleted_at is not null or product.status<>'active' or not product.public_visible or
  variant.deleted_at is not null or variant.status<>'active' or not variant.public_visible or variant.currency<>'USD' or
  variant.price_cents not between 1 and 100000000 or variant.sku is distinct from pack.sku then
  raise exception 'fulfillment_catalog_review_sale_pack_required' using errcode='23514';end if;
 select * into batch from public.batches where id=p_batch and tenant_id=p_owner for share nowait;
 if batch.id is null or batch.product_id is distinct from product.id or batch.variant_id is distinct from p_variant or
  batch.deleted_at is not null or batch.status<>'available' or batch.expires_at is null or batch.expires_at<=current_date or
  batch.quantity_available<1 or exists(select 1 from app_private.fulfillment_repack_work where source_batch_id=p_batch and status='staged') then
  raise exception 'fulfillment_catalog_review_lot_unavailable' using errcode='23514';end if;
 select * into receipt from app_private.fulfillment_package_receipts where batch_id=p_batch;
 select * into output from app_private.fulfillment_package_repack_outputs where batch_id=p_batch;
 if receipt.id is not null then
  origin:='receipt';
  select id into quality_id from app_private.fulfillment_package_quality_events where receipt_id=receipt.id and decision='release';
  if receipt.owner_tenant_id<>p_owner or receipt.custodian_provider_id is distinct from location.provider_id or
   receipt.location_id<>location.id or receipt.variant_id<>p_variant or quality_id is null then
   raise exception 'fulfillment_catalog_review_source_unavailable' using errcode='23514';end if;
 elsif output.batch_id is not null then
  origin:='repack';
  select * into conversion from app_private.fulfillment_package_repack_events where id=output.event_id;
  if conversion.owner_tenant_id<>p_owner or conversion.custodian_provider_id is distinct from location.provider_id or
   conversion.location_id<>location.id or output.variant_id<>p_variant then
   raise exception 'fulfillment_catalog_review_source_unavailable' using errcode='23514';end if;
  perform app_private.require_repack_output_sale_safe(p_batch);
  select q.id,q.parent_generation::text into quality_id,parent_generation from app_private.fulfillment_repack_output_quality_events q
   where q.batch_id=p_batch and q.decision='release';
  parent_id:=conversion.source_batch_id;
  select * into receipt from app_private.fulfillment_package_receipts where id=conversion.source_receipt_id;
 else raise exception 'fulfillment_catalog_review_source_unavailable' using errcode='23514';end if;
 select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=p_owner and
  custodian_provider_id is not distinct from location.provider_id and location_id=location.id and batch_id=p_batch for share nowait;
 if balance.id is null or balance.quantity_on_hand<1 then
  raise exception 'fulfillment_catalog_review_source_unavailable' using errcode='23514';end if;
 if settings.mode='organization_tier' then
  approved:=app_private.registered_pack_tier_price(p_owner,p_variant,account.pricing_tier,true);
  if approved is null or account.pricing_tier is null then
   raise exception 'fulfillment_catalog_review_pack_price_required' using errcode='23514';end if;
 elsif settings.mode<>'standard' or exists(select 1 from app_private.fulfillment_pack_tier_price_events where variant_id=p_variant) then
  raise exception 'fulfillment_catalog_review_pack_price_required' using errcode='23514';end if;
 select * into existing from public.bulk_buyer_catalog where tenant_id=p_owner and account_id=p_account and
  variant_id=p_variant and batch_id=p_batch for share nowait;
 perform app_private.require_product_publication_authority(p_owner);
 perform app_private.validate_fulfillment_stock_location(p_owner,location.provider_id,location.id);
 return jsonb_build_object('preview_only',true,'inventory_changed',false,'catalog_saved',false,'owner_tenant_id',p_owner,
  'account',jsonb_build_object('id',account.id,'name',account.name,'commercial_version',account.commercial_version,
   'currency',account.currency,'pricing_tier',account.pricing_tier),
  'source',jsonb_build_object('location_id',location.id,'location_name',location.name,'location_version',location.version,
   'custodian_provider_id',location.provider_id,'balance_id',balance.id,'balance_version',balance.version,
   'available_packages',balance.quantity_on_hand,'batch_available_packages',batch.quantity_available),
  'product',jsonb_build_object('id',product.id,'name',product.name,'family_code',family.family_code,
   'classification',product.classification,'requires_age_gate',product.requires_age_gate,'compliance_summary',product.compliance_summary,
   'updated_at',to_char(product.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')),
  'pack',jsonb_build_object('variant_id',p_variant,'name',variant.name,'sku',pack.sku,'units_per_pack',pack.units_per_pack,
   'inventory_only',false,'currency',variant.currency,'base_price_cents',variant.price_cents,
   'updated_at',to_char(variant.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')),
  'lot',jsonb_build_object('batch_id',p_batch,'lot_number',batch.lot_number,'supplier_lot_number',receipt.supplier_lot_number,
   'manufactured_at',batch.manufactured_at,'expires_at',batch.expires_at,'origin',origin,'source_receipt_id',receipt.id,
   'quality_event_id',quality_id,'parent_batch_id',parent_id,'parent_generation',parent_generation,
   'updated_at',to_char(batch.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')),
  'pricing',jsonb_build_object('mode',settings.mode,'approved_by',settings.approved_by,'approval_reference',settings.approval_reference,
   'created_at',settings.created_at,'approved_pack_terms',approved),
  'existing_catalog',case when existing.id is null then null else jsonb_build_object('id',existing.id,'version',existing.version,
   'active',existing.active,'unit_price_cents',existing.unit_price_cents,'minimum_quantity',existing.minimum_quantity,
   'quantity_increment',existing.quantity_increment,'maximum_quantity',existing.maximum_quantity,
   'price_tiers',existing.price_tiers,'pack_price_event_id',existing.pack_price_event_id) end);
exception when lock_not_available then raise exception 'fulfillment_catalog_review_busy' using errcode='40001';
end $$;
revoke all on function public.read_fulfillment_buyer_catalog_review(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_catalog_review(uuid,uuid,uuid,uuid) to authenticated;
commit;
