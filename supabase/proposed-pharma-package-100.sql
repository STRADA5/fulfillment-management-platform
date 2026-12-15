-- Reviewed box-of-100 support. No grants, stock, price, membership or payment writes.
begin;
do $guard$ begin
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private' and p.proname='current_shared_stock_checkout_pack' and pg_get_function_identity_arguments(p.oid)='p_account bulk_buyer_accounts, p_variant uuid') is distinct from '41486be368727f8edf31c0ff396f25fd' then raise exception 'pharma_package_predecessor_changed: current_shared_stock_checkout_pack';end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private' and p.proname='stage_shared_stock_assembly_hold' and pg_get_function_identity_arguments(p.oid)='p_owner uuid, p_custodian uuid, p_location uuid, p_product uuid, p_targets jsonb, p_request uuid, p_account uuid') is distinct from '5018a9725d79f7a25d05eb86e5dc5c58' then raise exception 'pharma_package_predecessor_changed: stage_shared_stock_assembly_hold';end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private' and p.proname='approved_selling_variant_price' and pg_get_function_identity_arguments(p.oid)='p_seller uuid, p_variant uuid, p_mode text') is distinct from '8d090d804d1ede46c2f876c0c8c847d9' then raise exception 'pharma_package_predecessor_changed: approved_selling_variant_price';end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private' and p.proname='approved_top_tier_variant_price' and pg_get_function_identity_arguments(p.oid)='p_seller uuid, p_variant uuid') is distinct from '79644b76f173912273849887cfb635b1' then raise exception 'pharma_package_predecessor_changed: approved_top_tier_variant_price';end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private' and p.proname='company_price_rules' and pg_get_function_identity_arguments(p.oid)='p_cost integer, p_rules jsonb, p_prices jsonb, p_materials boolean') is distinct from '86d4006756602ac02bbc2fa701430422' then raise exception 'pharma_package_predecessor_changed: company_price_rules';end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private' and p.proname='company_product_publication_snapshot' and pg_get_function_identity_arguments(p.oid)='p_owner uuid, p_product uuid, p_write boolean') is distinct from 'f1181147dc76440f1e89bfc4ee3d4721' then raise exception 'pharma_package_predecessor_changed: company_product_publication_snapshot';end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='add_fulfillment_company_product' and pg_get_function_identity_arguments(p.oid)='p_tenant uuid, p_book uuid, p_binding_version integer, p_request uuid, p_data jsonb') is distinct from '7b5a73d66a9bd56c4f7c0019c5542634' then raise exception 'pharma_package_predecessor_changed: add_fulfillment_company_product';end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='create_fulfillment_client_quote' and pg_get_function_identity_arguments(p.oid)='p_tenant uuid, p_book uuid, p_version integer, p_mode text, p_request uuid, p_data jsonb') is distinct from '6f7499f62eac37278e24560d3ccb9ca8' then raise exception 'pharma_package_predecessor_changed: create_fulfillment_client_quote';end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='create_fulfillment_product_draft' and pg_get_function_identity_arguments(p.oid)='p_tenant uuid, p_data jsonb, p_request uuid') is distinct from '009f2255cf23e14c2bce2968605860d0' then raise exception 'pharma_package_predecessor_changed: create_fulfillment_product_draft';end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='preview_fulfillment_package_repack' and pg_get_function_identity_arguments(p.oid)='p_owner uuid, p_custodian uuid, p_location uuid, p_batch uuid, p_package_count integer, p_target_size integer, p_target_count integer') is distinct from '9163ee032efbeee56a3cf469a6e3e722' then raise exception 'pharma_package_predecessor_changed: preview_fulfillment_package_repack';end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='preview_fulfillment_repack_reconciliation' and pg_get_function_identity_arguments(p.oid)='p_owner uuid, p_custodian uuid, p_location uuid, p_work uuid, p_expected_version integer, p_counts jsonb') is distinct from '8c9e665202b3ffa52e211791aa4b9d26' then raise exception 'pharma_package_predecessor_changed: preview_fulfillment_repack_reconciliation';end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='register_priced_company_product' and pg_get_function_identity_arguments(p.oid)='p_tenant uuid, p_book uuid, p_version integer, p_request uuid, p_data jsonb') is distinct from 'dfc3fec7add608ebd9e827a7731467ab' then raise exception 'pharma_package_predecessor_changed: register_priced_company_product';end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='save_company_price_revision' and pg_get_function_identity_arguments(p.oid)='p_seller uuid, p_book uuid, p_binding_version integer, p_request uuid, p_change jsonb') is distinct from 'eab76d845cddff8674082d6055e6fb58' then raise exception 'pharma_package_predecessor_changed: save_company_price_revision';end if;
 if (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid='app_private.client_supplier_sku_mappings'::regclass and c.conname='client_supplier_sku_mappings_units_per_pack_check') is distinct from 'CHECK ((units_per_pack = ANY (ARRAY[1, 6, 10, 12])))' then raise exception 'pharma_package_constraint_changed: client_supplier_sku_mappings';end if;
 if (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid='app_private.fulfillment_package_receipts'::regclass and c.conname='fulfillment_package_receipts_units_per_pack_check') is distinct from 'CHECK ((units_per_pack = ANY (ARRAY[1, 6, 10, 12])))' then raise exception 'pharma_package_constraint_changed: fulfillment_package_receipts';end if;
 if (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid='app_private.fulfillment_package_repack_outputs'::regclass and c.conname='fulfillment_package_repack_outputs_units_per_pack_check') is distinct from 'CHECK ((units_per_pack = ANY (ARRAY[1, 6, 10, 12])))' then raise exception 'pharma_package_constraint_changed: fulfillment_package_repack_outputs';end if;
 if (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid='app_private.fulfillment_selling_price_variants'::regclass and c.conname='fulfillment_selling_price_variants_pack_count_check') is distinct from 'CHECK ((pack_count = ANY (ARRAY[1, 6, 10, 12])))' then raise exception 'pharma_package_constraint_changed: fulfillment_selling_price_variants';end if;
 if (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid='app_private.fulfillment_variant_packs'::regclass and c.conname='fulfillment_variant_packs_units_per_pack_check') is distinct from 'CHECK ((units_per_pack = ANY (ARRAY[1, 6, 10, 12])))' then raise exception 'pharma_package_constraint_changed: fulfillment_variant_packs';end if;
 if (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid='app_private.shared_stock_assembly_outputs'::regclass and c.conname='shared_stock_assembly_outputs_size_check') is distinct from 'CHECK ((size = ANY (ARRAY[1, 6, 10, 12])))' then raise exception 'pharma_package_constraint_changed: shared_stock_assembly_outputs';end if;
 if (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid='app_private.shared_stock_assembly_sources'::regclass and c.conname='shared_stock_assembly_sources_units_per_pack_check') is distinct from 'CHECK ((units_per_pack = ANY (ARRAY[1, 6, 10, 12])))' then raise exception 'pharma_package_constraint_changed: shared_stock_assembly_sources';end if;
end $guard$;
alter table app_private.client_supplier_sku_mappings drop constraint client_supplier_sku_mappings_units_per_pack_check;
alter table app_private.client_supplier_sku_mappings add constraint client_supplier_sku_mappings_units_per_pack_check check (units_per_pack in (1,6,10,12,100));
alter table app_private.fulfillment_package_receipts drop constraint fulfillment_package_receipts_units_per_pack_check;
alter table app_private.fulfillment_package_receipts add constraint fulfillment_package_receipts_units_per_pack_check check (units_per_pack in (1,6,10,12,100));
alter table app_private.fulfillment_package_repack_outputs drop constraint fulfillment_package_repack_outputs_units_per_pack_check;
alter table app_private.fulfillment_package_repack_outputs add constraint fulfillment_package_repack_outputs_units_per_pack_check check (units_per_pack in (1,6,10,12,100));
alter table app_private.fulfillment_selling_price_variants drop constraint fulfillment_selling_price_variants_pack_count_check;
alter table app_private.fulfillment_selling_price_variants add constraint fulfillment_selling_price_variants_pack_count_check check (pack_count in (1,6,10,12,100));
alter table app_private.fulfillment_variant_packs drop constraint fulfillment_variant_packs_units_per_pack_check;
alter table app_private.fulfillment_variant_packs add constraint fulfillment_variant_packs_units_per_pack_check check (units_per_pack in (1,6,10,12,100));
alter table app_private.shared_stock_assembly_outputs drop constraint shared_stock_assembly_outputs_size_check;
alter table app_private.shared_stock_assembly_outputs add constraint shared_stock_assembly_outputs_size_check check (size in (1,6,10,12,100));
alter table app_private.shared_stock_assembly_sources drop constraint shared_stock_assembly_sources_units_per_pack_check;
alter table app_private.shared_stock_assembly_sources add constraint shared_stock_assembly_sources_units_per_pack_check check (units_per_pack in (1,6,10,12,100));
CREATE OR REPLACE FUNCTION app_private.current_shared_stock_checkout_pack(p_account bulk_buyer_accounts, p_variant uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare terms jsonb; pack app_private.fulfillment_variant_packs; publication uuid;
begin
  terms:=app_private.registered_pack_tier_price(p_account.tenant_id,p_variant,p_account.pricing_tier,true);
  select * into pack from app_private.fulfillment_variant_packs where variant_id=p_variant for share nowait;
  select e.id into publication from app_private.fulfillment_product_publication_events e
    join public.products p on p.id=e.product_id and p.tenant_id=e.owner_tenant_id
    join public.product_variants v on v.id=p_variant and v.product_id=p.id and v.tenant_id=p.tenant_id
    where e.product_id=pack.product_id and e.owner_tenant_id=p_account.tenant_id and p.status='active'
      and v.status='active' and v.public_visible and v.sku=pack.sku;
  if pack.units_per_pack not in (6,10,12,100) or pack.inventory_only or publication is null or terms is null or
    (terms->>'unit_price_cents')::integer<=0 or terms->>'minimum_quantity' is distinct from '1' or terms->>'quantity_increment' is distinct from '1' then
    raise exception 'shared_stock_checkout_pack_unavailable' using errcode='23514'; end if;
  return terms||jsonb_build_object('variant_id',p_variant,'product_id',pack.product_id,'size',pack.units_per_pack,'sku',pack.sku,'publication_id',publication)
    ||app_private.customer_product_specification_fields(p_account.tenant_id,p_variant);
end $function$
;
CREATE OR REPLACE FUNCTION app_private.stage_shared_stock_assembly_hold(p_owner uuid, p_custodian uuid, p_location uuid, p_product uuid, p_targets jsonb, p_request uuid, p_account uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_shared_stock_hold_actor(p_owner,p_custodian,p_location,p_account);
  previous app_private.shared_stock_assembly_holds; line record; source record; target record;
  hold uuid:=gen_random_uuid(); needed bigint:=0; remaining bigint; used bigint; opened integer;
  held_at timestamptz; reviewed jsonb:='{}'; singles bigint:=0;
begin
  if p_product is null or p_request is null or jsonb_typeof(p_targets) is distinct from 'object' or p_targets='{}' then
    raise exception 'shared_stock_hold_input_invalid' using errcode='22023'; end if;
  for line in select * from jsonb_each(p_targets) loop
    if line.key not in ('1','6','10','12','100') or jsonb_typeof(line.value)<>'number' or line.value::text !~ '^[1-9][0-9]{0,9}$' or line.value::text::numeric>2147483647 then
      raise exception 'shared_stock_hold_input_invalid' using errcode='22023'; end if;
    needed:=needed+line.key::integer*line.value::text::bigint;
  end loop;
  -- Lock the original key independently of the source pool. A successful retry
  -- returns the original proof even when the sources are no longer available.
  if not pg_try_advisory_xact_lock(hashtextextended('shared-stock-stage:'||actor::text||':'||p_request::text,0)) then
    raise exception 'shared_stock_hold_busy' using errcode='40001'; end if;
  select * into previous from app_private.shared_stock_assembly_holds where actor_id=actor and request_id=p_request;
  if found then
    if (previous.owner_id,previous.custodian_id,previous.location_id,previous.product_id,previous.account_id,previous.targets)
        is distinct from (p_owner,p_custodian,p_location,p_product,p_account,p_targets) then
      raise exception 'shared_stock_hold_request_conflict' using errcode='23505'; end if;
    return jsonb_build_object('hold_id',previous.id,'requested_units',previous.requested_units,'replayed',true,
      'status',case when exists(select 1 from app_private.shared_stock_assembly_releases where hold_id=previous.id) then 'released_untouched'
        when exists(select 1 from app_private.shared_stock_assembly_completions where hold_id=previous.id) then 'awaiting_quality_review' else 'awaiting_assembly' end);
  end if;

  -- Use a stable lock order on real physical rows. After the locks, derive
  -- candidates again under READ COMMITTED; never trust a client stock snapshot.
  perform 1 from public.batches b join app_private.fulfillment_package_receipts r on r.batch_id=b.id
    where b.product_id=p_product and b.tenant_id=p_owner and r.owner_tenant_id=p_owner
      and r.custodian_provider_id is not distinct from p_custodian and r.location_id=p_location
    order by b.id for update of b nowait;
  perform 1 from public.fulfillment_stock_balances s join public.batches b on b.id=s.batch_id
    join app_private.fulfillment_package_receipts r on r.batch_id=b.id
    where b.product_id=p_product and b.tenant_id=p_owner and r.owner_tenant_id=p_owner
      and r.custodian_provider_id is not distinct from p_custodian and r.location_id=p_location
    order by s.batch_id,s.id for update of s nowait;
  perform app_private.require_shared_stock_hold_actor(p_owner,p_custodian,p_location,p_account);
  for target in select vp.units_per_pack,v.id,v.sku from app_private.fulfillment_variant_packs vp
    join public.product_variants v on v.id=vp.variant_id and v.product_id=vp.product_id and v.sku=vp.sku
    join public.products p on p.id=v.product_id
    where vp.product_id=p_product and v.tenant_id=p_owner and p.tenant_id=p_owner
      and v.deleted_at is null and p.deleted_at is null and v.status in ('active','hidden') and p.status in ('active','draft')
    order by v.id for share of v,p nowait loop
    reviewed:=reviewed||jsonb_build_object(target.units_per_pack::text,jsonb_build_object('variant_id',target.id,'sku',target.sku));
  end loop;
  if not reviewed ?& array(select jsonb_object_keys(p_targets)) then
    raise exception 'shared_stock_hold_target_missing' using errcode='23514'; end if;
  insert into app_private.shared_stock_assembly_holds(id,owner_id,custodian_id,location_id,product_id,account_id,actor_id,request_id,targets,reviewed_targets,requested_units)
    values(hold,p_owner,p_custodian,p_location,p_product,p_account,actor,p_request,p_targets,reviewed,needed);
  remaining:=needed;
  for source in select b.id,b.expires_at,r.id as receipt_id,r.units_per_pack,r.supplier_lot_number,
    q.id as quality_id,s.id as balance_id,s.quantity_on_hand,s.version
    from public.batches b join app_private.fulfillment_package_receipts r on r.batch_id=b.id and r.variant_id=b.variant_id
    join app_private.fulfillment_package_quality_events q on q.receipt_id=r.id and q.batch_id=b.id and q.decision='release'
    join public.fulfillment_stock_balances s on s.batch_id=b.id and s.stock_owner_tenant_id=r.owner_tenant_id
      and s.custodian_provider_id is not distinct from r.custodian_provider_id and s.location_id=r.location_id
    where b.product_id=p_product and b.tenant_id=p_owner and b.status='available' and b.deleted_at is null
      and b.expires_at>current_date and b.expires_at=r.expires_at and not r.expired_at_receipt
      and r.owner_tenant_id=p_owner and r.custodian_provider_id is not distinct from p_custodian and r.location_id=p_location
      and reviewed->(r.units_per_pack::text)->>'variant_id'=b.variant_id::text and reviewed->(r.units_per_pack::text)->>'sku'=r.sku
      and s.quantity_on_hand=b.quantity_available and s.quantity_on_hand>0
      and not exists(select 1 from public.fulfillment_stock_balances other where other.batch_id=b.id and other.id<>s.id and other.quantity_on_hand>0)
      and not exists(select 1 from public.order_inventory_reservations res where res.batch_id=b.id and res.status in ('reserved','allocated'))
      and not exists(select 1 from app_private.fulfillment_repack_work w where w.source_batch_id=b.id and w.status='staged')
      and not exists(select 1 from public.fulfillment_transfer_lines l join public.fulfillment_transfers t on t.id=l.transfer_id
        where l.batch_id=b.id and t.status in ('requested','dispatched','exception'))
    order by b.expires_at,b.id loop
    exit when remaining=0;
    used:=least(remaining,source.quantity_on_hand::bigint*source.units_per_pack);
    opened:=((used+source.units_per_pack-1)/source.units_per_pack)::integer;
    singles:=singles+opened::bigint*source.units_per_pack-used;
    update public.batches set status='held',updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond')
      where id=source.id returning updated_at into held_at;
    insert into app_private.shared_stock_assembly_sources values(hold,source.id,source.balance_id,source.receipt_id,source.quality_id,
      held_at,source.version,source.quantity_on_hand,opened,source.units_per_pack,used,source.supplier_lot_number,source.expires_at);
    remaining:=remaining-used;
  end loop;
  if remaining>0 then raise exception 'shared_stock_hold_insufficient' using errcode='23514'; end if;
  if singles>0 and not reviewed ? '1' then raise exception 'shared_stock_hold_single_target_missing' using errcode='23514'; end if;
  perform app_private.require_shared_stock_hold_actor(p_owner,p_custodian,p_location,p_account);
  return jsonb_build_object('hold_id',hold,'requested_units',needed,'replayed',false,'status','awaiting_assembly');
exception when lock_not_available then raise exception 'shared_stock_hold_busy' using errcode='40001';
end $function$
;
CREATE OR REPLACE FUNCTION app_private.approved_selling_variant_price(p_seller uuid, p_variant uuid, p_mode text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare binding app_private.fulfillment_selling_price_sellers;link app_private.fulfillment_selling_price_variants;
 book app_private.fulfillment_selling_price_books;source jsonb;pack_key text;amount bigint;cost jsonb;
begin
 if p_mode='top_tier' then return app_private.approved_top_tier_variant_price(p_seller,p_variant);end if;
 if p_mode is null or p_mode not in('retail','tier_2','tier_3') then raise exception 'selling_price_mode_invalid' using errcode='22023';end if;
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_seller and status='active';
 select * into link from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_seller and variant_id=p_variant;
 if binding.book_id is null or link.book_id is distinct from binding.book_id then return null;end if;
 if not exists(select 1 from public.product_variants v where v.id=p_variant and v.tenant_id=p_seller and v.deleted_at is null) then return null;end if;
 if not exists(select 1 from app_private.fulfillment_variant_packs pack where pack.variant_id=p_variant
  and pack.units_per_pack=link.pack_count and not pack.inventory_only) then return null;end if;
 select * into book from app_private.fulfillment_selling_price_books where id=link.book_id;
 pack_key:=case link.pack_count when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' when 100 then 'hundred' end;
 if p_mode='retail' then source:=book.retail_rows->link.retail_index;else source:=book.wholesale_rows->link.wholesale_index;end if;
 if source is null then return null;end if;
 if source->>'catalog_status'='removed' then return null;end if;
 if link.offer_kind='with_materials' and (p_mode<>'retail' or link.pack_count not in(6,12) or not exists(
  select 1 from public.product_variants v where v.id=p_variant and v.tenant_id=p_seller and v.option_values->>'fulfillment_offer_kind'='with_materials'
 ))then return null;end if;
 if link.offer_kind='standard' and exists(select 1 from public.product_variants v where v.id=p_variant and v.option_values->>'fulfillment_offer_kind'='with_materials') then return null;end if;
 if p_mode='retail' then amount:=(source->(case when link.offer_kind='with_materials' then 'material_prices' else 'prices' end)->>pack_key)::bigint;
 else amount:=(source->p_mode->>pack_key)::bigint;end if;
 if amount is null or amount not between 1 and 1000000000 then return null;end if;
 return jsonb_build_object('book_id',book.id,'book_version',book.version,'link_version',link.version,
  'price_mode',p_mode,'pack_count',link.pack_count,'offer_kind',link.offer_kind,'unit_price_cents',amount);
end$function$
;
CREATE OR REPLACE FUNCTION app_private.approved_top_tier_variant_price(p_seller uuid, p_variant uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare binding app_private.fulfillment_selling_price_sellers;link app_private.fulfillment_selling_price_variants;book app_private.fulfillment_selling_price_books;sheet app_private.fulfillment_named_price_sheets;source_row jsonb;matches jsonb;chosen jsonb;key text;amount bigint;source_owner uuid;begin
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_seller and status='active';
 select * into link from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_seller and variant_id=p_variant;
 if binding.book_id is null or link.book_id is distinct from binding.book_id or link.offer_kind<>'standard' then return null;end if;
 if not exists(select 1 from public.product_variants v join app_private.fulfillment_variant_packs p on p.variant_id=v.id where v.id=p_variant and v.tenant_id=p_seller and v.deleted_at is null and p.units_per_pack=link.pack_count and not p.inventory_only and coalesce(v.option_values->>'fulfillment_offer_kind','standard')='standard')then return null;end if;
 select * into book from app_private.fulfillment_selling_price_books where id=link.book_id;
 source_row:=book.wholesale_rows->link.wholesale_index;
 if source_row is null or coalesce(source_row->>'catalog_status','active')<>'active' then return null;end if;
 source_owner:=app_private.company_quote_top_tier_source(p_seller);if source_owner is null then return null;end if;
 select * into sheet from app_private.fulfillment_named_price_sheets where owner_tenant_id=source_owner and plan_key='top-tier' order by version desc limit 1;
 select jsonb_agg(jsonb_build_object('index',n-1,'row',r))into matches from jsonb_array_elements(app_private.company_quote_top_tier_rows(source_owner,sheet.version))with ordinality a(r,n) where r->>'source_code'=source_row->>'source_code' and r->>'specification'=source_row->>'specification' and coalesce(r->>'catalog_status','active')='active';
 if matches is null or jsonb_array_length(matches)<>1 then return null;end if;chosen:=matches->0;
 key:=case link.pack_count when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' when 100 then 'hundred' end;amount:=(chosen->'row'->'prices'->>key)::bigint;
 if amount is null or amount not between 1 and 1000000000 then return null;end if;
 return jsonb_build_object('book_id',book.id,'book_version',book.version,'link_version',link.version,'price_mode','top_tier','pack_count',link.pack_count,'offer_kind','standard','unit_price_cents',amount,'named_source_index',chosen->'index','named_sheet',jsonb_build_object('owner_tenant_id',source_owner,'plan_key','top-tier','version',sheet.version,'source_sha256',sheet.source_sha256));
end$function$
;
CREATE OR REPLACE FUNCTION app_private.company_price_rules(p_cost integer, p_rules jsonb, p_prices jsonb, p_materials boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare keys text[]:=case when p_materials then array['six','twelve'] when p_rules ? 'hundred' or p_prices ? 'hundred' then array['hundred','single','six','ten','twelve'] else array['single','six','ten','twelve'] end;
 k text;r jsonb;amount numeric;result jsonb:='{}';
begin
 if p_cost is null or p_cost not between 1 and 1000000000 or jsonb_typeof(p_rules) is distinct from 'object'
  or (select array_agg(key order by key) from jsonb_object_keys(p_rules) key) is distinct from (select array_agg(key order by key) from unnest(keys) key)
 then raise exception 'company_formula_invalid' using errcode='22023';end if;
 foreach k in array keys loop
  r:=p_rules->k;
  if r='null'::jsonb and p_prices->k='null'::jsonb then result:=result||jsonb_build_object(k,null);continue;end if;
  if p_prices->k='null'::jsonb or jsonb_typeof(r) is distinct from 'object'
   or (select array_agg(key order by key) from jsonb_object_keys(r) key) is distinct from array['denominator','fee_cents','numerator']
   or jsonb_typeof(r->'numerator') is distinct from 'number' or r->>'numerator' !~ '^(0|[1-9][0-9]{0,9})$'
   or jsonb_typeof(r->'denominator') is distinct from 'number' or r->>'denominator' !~ '^[1-9][0-9]{0,9}$'
   or jsonb_typeof(r->'fee_cents') is distinct from 'number' or r->>'fee_cents' !~ '^(0|[1-9][0-9]{0,9})$'
  then raise exception 'company_formula_invalid' using errcode='22023';end if;
  if (r->>'numerator')::numeric>1000000000 or (r->>'denominator')::numeric>1000000000 or (r->>'fee_cents')::numeric>1000000000 then
   raise exception 'company_formula_invalid' using errcode='22023';end if;
  amount:=round(p_cost::numeric*(r->>'numerator')::numeric/(r->>'denominator')::numeric)+(r->>'fee_cents')::numeric;
  if amount not between 1 and 1000000000 then raise exception 'company_formula_out_of_range' using errcode='22023';end if;
  result:=result||jsonb_build_object(k,amount::integer);
 end loop;
 return result;
end$function$
;
CREATE OR REPLACE FUNCTION app_private.company_product_publication_snapshot(p_owner uuid, p_product uuid, p_write boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_company_product_manager(p_owner,p_write);
 product public.products;family app_private.fulfillment_product_families;variant public.product_variants;
 pack app_private.fulfillment_variant_packs;link app_private.fulfillment_selling_price_variants;
 binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;
 packs jsonb:='[]';key text;retail jsonb;tier2 jsonb;tier3 jsonb;price jsonb;
begin
 if not (exists(select 1 from app_private.fulfillment_selling_price_events e where e.owner_tenant_id=p_owner
  and e.event_kind='company_product_added' and e.result->'product'->>'product_id'=p_product::text) or exists(select 1 from app_private.fulfillment_priced_product_registrations r where r.tenant_id=p_owner and r.product_id=p_product)) then
  raise exception 'company_product_creation_required' using errcode='23514';end if;
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_owner and status='active' for share nowait;
 select * into book from app_private.fulfillment_selling_price_books where id=binding.book_id;
 if book.id is null then raise exception 'company_price_book_required' using errcode='23514';end if;
 if p_write then select * into product from public.products where id=p_product and tenant_id=p_owner for update nowait;
 else select * into product from public.products where id=p_product and tenant_id=p_owner for share nowait;end if;
 select * into family from app_private.fulfillment_product_families where product_id=p_product and tenant_id=p_owner;
 if product.id is null or family.product_id is null or product.deleted_at is not null or product.status<>'draft' or product.public_visible then
  raise exception 'fulfillment_publication_initial_draft_required' using errcode='23514';end if;
 if p_write then perform 1 from public.product_variants where product_id=p_product order by id for update nowait;
 else perform 1 from public.product_variants where product_id=p_product order by id for share nowait;end if;
 for variant in select * from public.product_variants where product_id=p_product order by id loop
  select * into pack from app_private.fulfillment_variant_packs where variant_id=variant.id and product_id=p_product;
  select * into link from app_private.fulfillment_selling_price_variants where variant_id=variant.id and seller_tenant_id=p_owner for share nowait;
  if pack.variant_id is null or pack.inventory_only or link.variant_id is null or link.book_id<>binding.book_id or link.pack_count<>pack.units_per_pack
   or link.offer_kind<>'standard' or variant.tenant_id<>p_owner or variant.deleted_at is not null or variant.status<>'hidden' or variant.public_visible
   or variant.currency<>'USD' or variant.price_cents not between 1 and 100000000
   or variant.sku is distinct from pack.sku or variant.sku is distinct from family.family_code||(case when pack.units_per_pack=1 then '-S1' else '-K'||pack.units_per_pack::text end) then
   raise exception 'company_product_pack_price_required' using errcode='23514';end if;
  key:=case pack.units_per_pack when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' when 100 then 'hundred' end;
  retail:=case when coalesce(book.retail_rows->link.retail_index->>'catalog_status','active')='active' then coalesce(book.retail_rows->link.retail_index->'prices'->key,'null'::jsonb) else 'null'::jsonb end;
  tier2:=case when coalesce(book.wholesale_rows->link.wholesale_index->>'catalog_status','active')='active' then coalesce(book.wholesale_rows->link.wholesale_index->'tier_2'->key,'null'::jsonb) else 'null'::jsonb end;
  tier3:=case when coalesce(book.wholesale_rows->link.wholesale_index->>'catalog_status','active')='active' then coalesce(book.wholesale_rows->link.wholesale_index->'tier_3'->key,'null'::jsonb) else 'null'::jsonb end;
  foreach price in array array[retail,tier2,tier3] loop
   if price='null'::jsonb then continue;end if;
   if price is null or jsonb_typeof(price)<>'number' or price::text !~ '^[1-9][0-9]{0,9}$' or price::numeric>1000000000 then
    raise exception 'company_product_pack_price_required' using errcode='23514';end if;
  end loop;
  if (retail is null or retail='null'::jsonb) and (tier2 is null or tier2='null'::jsonb) and (tier3 is null or tier3='null'::jsonb) then raise exception 'company_product_pack_price_required' using errcode='23514';end if;
  packs:=packs||jsonb_build_array(jsonb_build_object('variant_id',variant.id,'sku',variant.sku,'units_per_pack',pack.units_per_pack,
   'price_cents',variant.price_cents,'currency',variant.currency,'status',variant.status,'public_visible',variant.public_visible,
   'updated_at',to_char(variant.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   'approved_selling_prices',jsonb_build_object('retail_cents',retail,'tier_2_cents',tier2,'tier_3_cents',tier3,'link_version',link.version)));
 end loop;
 if jsonb_array_length(packs) not between 1 and 5 or exists(select 1 from public.bulk_buyer_catalog where tenant_id=p_owner
  and variant_id in(select id from public.product_variants where product_id=p_product)) then
  raise exception 'fulfillment_publication_initial_draft_required' using errcode='23514';end if;
 perform app_private.require_company_product_manager(p_owner,p_write);
 return jsonb_build_object('owner_tenant_id',p_owner,'product_id',p_product,'name',product.name,'family_code',family.family_code,
  'classification',product.classification,'requires_age_gate',product.requires_age_gate,'compliance_summary',product.compliance_summary,
  'status',product.status,'public_visible',product.public_visible,'pricing_mode','approved_book',
  'price_book',jsonb_build_object('id',book.id,'version',book.version,'binding_version',binding.version),
  'product_updated_at',to_char(product.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'packs',packs)||
   app_private.effective_product_specification_fields(p_owner,p_product);
exception when lock_not_available then raise exception 'fulfillment_publication_busy' using errcode='40001';
end$function$
;
CREATE OR REPLACE FUNCTION public.add_fulfillment_company_product(p_tenant uuid, p_book uuid, p_binding_version integer, p_request uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_company_product_manager(p_tenant,true);
 binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;
 payload jsonb;replay jsonb;result jsonb;draft jsonb;product_input jsonb;pack jsonb;v jsonb;
 retail_prices jsonb:='{"single":null,"six":null,"ten":null,"twelve":null}';tier2 jsonb:=retail_prices;tier3 jsonb:=retail_prices;
 rrules jsonb:=retail_prices;t2rules jsonb:=retail_prices;t3rules jsonb:=retail_prices;
 retail jsonb;wholesale jsonb;costs jsonb;new_id uuid:=gen_random_uuid();new_version integer;ri integer;wi integer;pack_key text;cost integer;
 base_packs jsonb:='[]';new_variants jsonb:='[]';is_supplier boolean;has_wholesale boolean:=false;seen integer[]:='{}';n integer;family text;spec text;
begin
 if p_request is null or p_binding_version is null or p_binding_version not between 0 and 2147483646 or (p_book is null)<>(p_binding_version=0)
  or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>50000
  or (select array_agg(key order by key) from jsonb_object_keys(p_data) key) is distinct from array['category','classification','family_code','name','packs','requires_age_gate','reviewed','specification','unit_cost_cents','unit_label']
  or p_data->'reviewed' is distinct from 'true'::jsonb or not app_private.valid_inventory_category(p_data->>'category')
  or jsonb_typeof(p_data->'unit_label') is distinct from 'string' or length(p_data->>'unit_label') not between 1 and 50 or p_data->>'unit_label'<>btrim(p_data->>'unit_label') or p_data->>'unit_label'~'[[:cntrl:]]'
  or jsonb_typeof(p_data->'unit_cost_cents') is distinct from 'number' or p_data->>'unit_cost_cents' !~ '^[1-9][0-9]{0,8}$' or (p_data->>'unit_cost_cents')::numeric>100000000
  or jsonb_typeof(p_data->'specification') is distinct from 'string' or length(p_data->>'specification')>4000
  or jsonb_typeof(p_data->'packs') is distinct from 'array' or jsonb_array_length(p_data->'packs') not between 1 and 5
 then raise exception 'company_product_input_invalid' using errcode='22023';end if;
 family:=p_data->>'family_code';cost:=(p_data->>'unit_cost_cents')::integer*10;
 if family !~ '^[A-Z0-9][A-Z0-9._-]{0,31}$' then raise exception 'company_product_input_invalid' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_data->'packs') p where p->>'units_per_pack'='100') then
  retail_prices:=retail_prices||'{"hundred":null}'::jsonb;tier2:=retail_prices;tier3:=retail_prices;
  rrules:=retail_prices;t2rules:=retail_prices;t3rules:=retail_prices;
 end if;
 for pack in select value from jsonb_array_elements(p_data->'packs') loop
  if jsonb_typeof(pack) is distinct from 'object' or (select array_agg(key order by key) from jsonb_object_keys(pack) key) is distinct from array['retail_cents','tier_2_cents','tier_3_cents','units_per_pack']
   or jsonb_typeof(pack->'units_per_pack') is distinct from 'number' or pack->>'units_per_pack' !~ '^(1|6|10|12|100)$'
  then raise exception 'company_product_pack_invalid' using errcode='22023';end if;
  n:=(pack->>'units_per_pack')::integer;
  if n=100 and (p_data->>'category' is distinct from 'pharmaceuticals' or length(family)>31) then raise exception 'company_product_pack_invalid' using errcode='22023';end if;if n=any(seen) then raise exception 'company_product_pack_invalid' using errcode='22023';end if;seen:=array_append(seen,n);
  foreach pack_key in array array['retail_cents','tier_2_cents','tier_3_cents'] loop
   if pack->pack_key='null'::jsonb then continue;end if;
   if jsonb_typeof(pack->pack_key) is distinct from 'number' or pack->>pack_key !~ '^[1-9][0-9]{0,8}$' or (pack->>pack_key)::numeric>100000000 then raise exception 'company_product_pack_invalid' using errcode='22023';end if;
  end loop;
  if coalesce(nullif(pack->'retail_cents','null'::jsonb),nullif(pack->'tier_2_cents','null'::jsonb),nullif(pack->'tier_3_cents','null'::jsonb)) is null then raise exception 'company_product_pack_invalid' using errcode='22023';end if;
  pack_key:=case n when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' when 100 then 'hundred' end;
  retail_prices:=jsonb_set(retail_prices,array[pack_key],pack->'retail_cents');tier2:=jsonb_set(tier2,array[pack_key],pack->'tier_2_cents');tier3:=jsonb_set(tier3,array[pack_key],pack->'tier_3_cents');
  if pack->'retail_cents'<>'null'::jsonb then rrules:=jsonb_set(rrules,array[pack_key],jsonb_build_object('numerator',(pack->>'retail_cents')::integer,'denominator',cost,'fee_cents',0));end if;
  if pack->'tier_2_cents'<>'null'::jsonb then has_wholesale:=true;t2rules:=jsonb_set(t2rules,array[pack_key],jsonb_build_object('numerator',(pack->>'tier_2_cents')::integer,'denominator',cost,'fee_cents',0));end if;
  if pack->'tier_3_cents'<>'null'::jsonb then has_wholesale:=true;t3rules:=jsonb_set(t3rules,array[pack_key],jsonb_build_object('numerator',(pack->>'tier_3_cents')::integer,'denominator',cost,'fee_cents',0));end if;
  base_packs:=base_packs||jsonb_build_array(jsonb_build_object('units_per_pack',n,'price_cents',coalesce((pack->>'retail_cents')::integer,(pack->>'tier_2_cents')::integer,(pack->>'tier_3_cents')::integer)));
 end loop;
 payload:=jsonb_build_object('tenant',p_tenant,'book',p_book,'binding_version',p_binding_version,'data',p_data);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'add_company_product',payload);
 perform app_private.require_company_product_manager(p_tenant,true);if replay is not null then return replay;end if;
 perform pg_advisory_xact_lock(hashtextextended('company_price_revision',0));
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_tenant for update nowait;
 if binding.seller_tenant_id is null then
  if p_book is not null or p_binding_version<>0 then raise exception 'company_prices_changed' using errcode='40001';end if;
 else
  if binding.status<>'active' then raise exception 'company_price_book_disabled' using errcode='42501';end if;
  if binding.book_id is distinct from p_book or binding.version<>p_binding_version then raise exception 'company_prices_changed' using errcode='40001';end if;
  select * into book from app_private.fulfillment_selling_price_books where id=p_book;
 end if;
 is_supplier:=exists(select 1 from public.fulfillment_provider_accounts where operator_tenant_id=p_tenant);
 if is_supplier and binding.seller_tenant_id is not null and binding.owner_tenant_id<>p_tenant then raise exception 'supplier_owned_catalog_required' using errcode='42501';end if;
 retail:=coalesce(book.retail_rows,'[]');wholesale:=coalesce(book.wholesale_rows,'[]');costs:=case when is_supplier then coalesce(book.cost_references,'[]') else '[]'::jsonb end;
 ri:=jsonb_array_length(retail);wi:=case when has_wholesale then jsonb_array_length(wholesale) end;
 if ri>=1000 or wi>=1000 or (is_supplier and jsonb_array_length(costs)<>ri) then raise exception 'company_price_book_limit' using errcode='23514';end if;
 if exists(select 1 from jsonb_array_elements(retail) r where lower(r->>'source_code')=lower(family)) then raise exception 'company_product_code_already_priced' using errcode='23505';end if;
 spec:=left(case when p_data->>'specification'<>'' then p_data->>'specification' else p_data->>'unit_label' end,300);
 product_input:=jsonb_build_object('name',p_data->>'name','family_code',family,'slug',lower(trim(both '-' from regexp_replace(family,'[^A-Za-z0-9]+','-','g')))||'-'||p_request::text,
  'classification',p_data->>'classification','category',p_data->>'category','requires_age_gate',p_data->'requires_age_gate','compliance_summary','',
  'packs',base_packs);
 if p_data->>'specification'<>'' then product_input:=product_input||jsonb_build_object('specification',jsonb_build_object('text',p_data->>'specification'));end if;
 draft:=public.create_fulfillment_product_draft(p_tenant,product_input,md5(p_request::text||':company-product-draft:'||p_tenant::text)::uuid);
 for v in select value from jsonb_array_elements(draft->'variants') loop
  update public.product_variants set name=case when (v->>'units_per_pack')::integer=1 then p_data->>'unit_label' when (v->>'units_per_pack')::integer=100 then 'Box of 100' else 'Kit of '||(v->>'units_per_pack')||' · '||(p_data->>'unit_label') end where id=(v->>'variant_id')::uuid and tenant_id=p_tenant;
  select v||jsonb_build_object('name',name) into v from public.product_variants where id=(v->>'variant_id')::uuid;
  new_variants:=new_variants||jsonb_build_array(v);
 end loop;
 draft:=jsonb_set(draft,'{variants}',new_variants);
 retail:=retail||jsonb_build_array(jsonb_build_object('source_code',family,'name',p_data->>'name','specification',spec,'sale_unit_label',p_data->>'unit_label','prices',retail_prices));
 if has_wholesale then wholesale:=wholesale||jsonb_build_array(jsonb_build_object('source_code',family,'name',p_data->>'name','specification',spec,'sale_unit_label',p_data->>'unit_label','tier_2',tier2,'tier_3',tier3));end if;
 if is_supplier then costs:=costs||jsonb_build_array(jsonb_build_object('actual_cost_ten_cents',cost));end if;
 select coalesce(max(version),0)+1 into new_version from app_private.fulfillment_selling_price_books where owner_tenant_id=p_tenant;
 insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,currency,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)
 values(new_id,p_tenant,new_version,'USD',retail,wholesale,costs,encode(sha256(convert_to(p_data::text,'UTF8')),'hex'),'Reviewed new company product and prices',actor);
 if binding.seller_tenant_id is null then
  insert into app_private.fulfillment_selling_price_sellers(seller_tenant_id,owner_tenant_id,book_id,status,approval_reference)values(p_tenant,p_tenant,new_id,'active','Reviewed company product setup');
 elsif binding.owner_tenant_id=p_tenant then
  perform 1 from app_private.fulfillment_selling_price_sellers where book_id=p_book and owner_tenant_id=p_tenant order by seller_tenant_id for update nowait;
  update app_private.fulfillment_selling_price_variants l set book_id=new_id,version=l.version+1,approval_reference='New company product revision' where l.book_id=p_book and exists(select 1 from app_private.fulfillment_selling_price_sellers s where s.seller_tenant_id=l.seller_tenant_id and s.owner_tenant_id=p_tenant and s.book_id=p_book);
  update app_private.fulfillment_selling_price_sellers set book_id=new_id,version=version+1 where book_id=p_book and owner_tenant_id=p_tenant;
  update app_private.fulfillment_client_selling_prices a set book_id=new_id,version=a.version+1,updated_by=actor,updated_at=clock_timestamp() where a.book_id=p_book and exists(select 1 from public.fulfillment_provider_accounts p where p.id=a.provider_id and p.operator_tenant_id=p_tenant);
 else
  update app_private.fulfillment_selling_price_variants set book_id=new_id,version=version+1 where seller_tenant_id=p_tenant and book_id=p_book;
  update app_private.fulfillment_selling_price_sellers set owner_tenant_id=p_tenant,book_id=new_id,version=version+1 where seller_tenant_id=p_tenant;
 end if;
 for v in select value from jsonb_array_elements(draft->'variants') loop
  insert into app_private.fulfillment_selling_price_variants(variant_id,seller_tenant_id,book_id,retail_index,wholesale_index,pack_count,approval_reference)
  values((v->>'variant_id')::uuid,p_tenant,new_id,ri,wi,(v->>'units_per_pack')::integer,'Reviewed new company product pack');
 end loop;
 insert into app_private.fulfillment_company_cost_profiles(seller_tenant_id,profile_key,retail_index,wholesale_index,cost_cents,rules,version,updated_by)
 values(p_tenant,ri::text||':'||coalesce(wi::text,'-'),ri,wi,cost,jsonb_build_object('retail',rrules,'tier_2',case when has_wholesale then t2rules else 'null'::jsonb end,'tier_3',case when has_wholesale then t3rules else 'null'::jsonb end,'materials',null),1,actor);
 result:=jsonb_build_object('tenant_id',p_tenant,'actor_user_id',actor,'request_id',p_request,'product_name',p_data->>'name','product',draft,'book_id',new_id,'binding_version',coalesce(binding.version,0)+1,'retail_index',ri,'wholesale_index',wi,
  'unit_label',p_data->>'unit_label','unit_cost_cents',(p_data->>'unit_cost_cents')::integer,'packs',p_data->'packs','inventory_received',false,'payments_changed',false,'existing_orders_changed',false);
 insert into app_private.fulfillment_selling_price_events(actor_user_id,request_id,owner_tenant_id,event_kind,payload,result)values(actor,p_request,p_tenant,'company_product_added',payload,result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'add_company_product',payload,result);
exception when lock_not_available then raise exception 'company_product_setup_busy' using errcode='40001';end$function$
;
CREATE OR REPLACE FUNCTION public.create_fulfillment_client_quote(p_tenant uuid, p_book uuid, p_version integer, p_mode text, p_request uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare named_owner uuid;named_sheet app_private.fulfillment_named_price_sheets;named_ref jsonb;named_rows jsonb;source_binding app_private.fulfillment_selling_price_sellers;actor uuid:=app_private.require_company_quote_actor(p_tenant);binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;payload jsonb;prior app_private.fulfillment_client_quotes;line jsonb;source_row jsonb;lines jsonb:='[]';idx integer;n integer;qty integer;each integer;original integer;total bigint:=0;key text;quote_id uuid:=gen_random_uuid();number text;stamp timestamptz:=clock_timestamp();result jsonb;company text;discount_value jsonb;deduction integer:=0;shipping_value integer:=0;extra_value integer:=0;quote_total bigint;replaced uuid;
begin
 if p_book is null or p_version is null or p_version not between 1 and 2147483646 or p_request is null or p_mode is null or p_mode not in ('retail','tier_2','top_tier') or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>50000 or (select array_agg(k order by k) from jsonb_object_keys(p_data-array['discount','shipping','shipping_extra_cents','replaces_quote_id']::text[]) k) is distinct from (case when p_mode='top_tier' then array['customer_email','customer_name','lines','named_sheet','notes','reviewed'] else array['customer_email','customer_name','lines','notes','reviewed'] end) or p_data->'reviewed' is distinct from 'true'::jsonb
 or jsonb_typeof(p_data->'customer_name') is distinct from 'string' or length(p_data->>'customer_name') not between 2 and 120 or p_data->>'customer_name'<>btrim(p_data->>'customer_name') or p_data->>'customer_name'~'[[:cntrl:]]'
 or (p_data->'customer_email'<>'null'::jsonb and (jsonb_typeof(p_data->'customer_email') is distinct from 'string' or length(p_data->>'customer_email')>254 or p_data->>'customer_email'<>lower(btrim(p_data->>'customer_email')) or p_data->>'customer_email'!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))
 or jsonb_typeof(p_data->'notes') is distinct from 'string' or length(p_data->>'notes')>2000 or (p_data->>'notes')~'[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]'
 or jsonb_typeof(p_data->'lines') is distinct from 'array' or jsonb_array_length(p_data->'lines') not between 1 and 50 then raise exception 'client_quote_input_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('tenant',p_tenant,'book',p_book,'version',p_version,'mode',p_mode,'data',p_data);
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,7651)) then raise exception 'client_quote_busy' using errcode='40001';end if;
 select * into prior from app_private.fulfillment_client_quotes where actor_user_id=actor and request_id=p_request;
 if found then if prior.request_payload is distinct from payload then raise exception 'client_quote_request_conflict' using errcode='23505';end if;return prior.result;end if;
 if p_data?'replaces_quote_id' then
  if jsonb_typeof(p_data->'replaces_quote_id')is distinct from 'string' or p_data->>'replaces_quote_id'!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'then raise exception 'quote_revision_invalid'using errcode='22023';end if;
  replaced:=(p_data->>'replaces_quote_id')::uuid;
  perform app_private.require_quote_editor(p_tenant,replaced);
  perform 1 from app_private.fulfillment_client_quotes where id=replaced and tenant_id=p_tenant for update nowait;
  if app_private.quote_is_deleted(p_tenant,replaced)or exists(select 1 from app_private.fulfillment_quote_revisions where previous_quote_id=replaced)then raise exception 'quote_revision_changed'using errcode='40001';end if;
 end if;
 perform app_private.require_selling_price_staff(p_tenant,true);
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_tenant for share nowait;
 if binding.status is distinct from 'active' or binding.book_id is distinct from p_book or binding.version is distinct from p_version then raise exception 'client_quote_prices_changed' using errcode='40001';end if;
 select * into book from app_private.fulfillment_selling_price_books where id=p_book;
 if p_mode='top_tier' then
  named_owner:=app_private.company_quote_top_tier_source(p_tenant);
  if named_owner is null then raise exception 'top_tier_quote_unavailable' using errcode='42501';end if;
  select * into source_binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=named_owner and owner_tenant_id=named_owner and status='active' for share nowait;
  select * into named_sheet from app_private.fulfillment_named_price_sheets where owner_tenant_id=named_owner and plan_key='top-tier' order by version desc limit 1 for share nowait;
  named_ref:=jsonb_build_object('owner_tenant_id',named_owner,'plan_key','top-tier','version',named_sheet.version,'source_sha256',named_sheet.source_sha256);
  if source_binding.book_id is null or named_sheet.version is null or p_data->'named_sheet' is distinct from named_ref then raise exception 'top_tier_quote_changed' using errcode='40001';end if;
  named_rows:=app_private.company_quote_top_tier_rows(named_owner,named_sheet.version);
 end if;
 for line in select value from jsonb_array_elements(p_data->'lines') loop
  if jsonb_typeof(line) is distinct from 'object' or (select array_agg(k order by k) from jsonb_object_keys(line) k) is distinct from array['quantity','source_index','unit_price_cents','units_per_pack'] or jsonb_typeof(line->'source_index') is distinct from 'number' or line->>'source_index'!~'^(0|[1-9][0-9]{0,2})$' or jsonb_typeof(line->'units_per_pack') is distinct from 'number' or line->>'units_per_pack'!~'^(1|6|10|12|100)$' or jsonb_typeof(line->'quantity') is distinct from 'number' or line->>'quantity'!~'^[1-9][0-9]{0,3}$' or jsonb_typeof(line->'unit_price_cents') is distinct from 'number' or line->>'unit_price_cents'!~'^[1-9][0-9]{0,8}$' or (line->>'unit_price_cents')::bigint>100000000 then raise exception 'client_quote_line_invalid' using errcode='22023';end if;
  idx:=(line->>'source_index')::integer;n:=(line->>'units_per_pack')::integer;qty:=(line->>'quantity')::integer;each:=(line->>'unit_price_cents')::integer;source_row:=case when p_mode='top_tier' then named_rows->idx when p_mode='retail' then book.retail_rows->idx else book.wholesale_rows->idx end;key:=case n when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' when 100 then 'hundred' end;
  original:=case when p_mode in('retail','top_tier') then (source_row->'prices'->>key)::integer else (source_row->'tier_2'->>key)::integer end;
  if source_row is null or coalesce(source_row->>'catalog_status','active')<>'active' or original is null or original<=0 then raise exception 'client_quote_product_unavailable' using errcode='23514';end if;
  total:=total+each::bigint*qty;if total>2000000000 then raise exception 'client_quote_total_limit' using errcode='22023';end if;
  lines:=lines||jsonb_build_array(jsonb_build_object('source_index',idx,'source_code',source_row->>'source_code','name',source_row->>'name','specification',source_row->>'specification','units_per_pack',n,'quantity',qty,'unit_price_cents',each,'approved_unit_price_cents',original,'line_total_cents',each::bigint*qty));
 end loop;
 if p_data?'discount' then
  discount_value:=p_data->'discount';
  if jsonb_typeof(discount_value)is distinct from 'object' or jsonb_typeof(discount_value->'kind')is distinct from 'string' then raise exception 'quote_discount_invalid'using errcode='22023';end if;
  if discount_value->>'kind'='percent' then
   if (select array_agg(k order by k)from jsonb_object_keys(discount_value)k)is distinct from array['basis_points','kind']or jsonb_typeof(discount_value->'basis_points')is distinct from 'number' or discount_value->>'basis_points'!~'^(0|[1-9][0-9]{0,4})$'then raise exception 'quote_discount_invalid'using errcode='22023';end if;
   if (discount_value->>'basis_points')::integer>10000 then raise exception 'quote_discount_invalid'using errcode='22023';end if;
   deduction:=round(total::numeric*(discount_value->>'basis_points')::numeric/10000)::integer;
  elsif discount_value->>'kind'='amount' then
   if (select array_agg(k order by k)from jsonb_object_keys(discount_value)k)is distinct from array['amount_cents','kind']or jsonb_typeof(discount_value->'amount_cents')is distinct from 'number' or discount_value->>'amount_cents'!~'^(0|[1-9][0-9]{0,9})$'then raise exception 'quote_discount_invalid'using errcode='22023';end if;
   if (discount_value->>'amount_cents')::numeric>2000000000 then raise exception 'quote_discount_invalid'using errcode='22023';end if;
   deduction:=(discount_value->>'amount_cents')::integer;
  else raise exception 'quote_discount_invalid'using errcode='22023';end if;
 end if;
 if deduction>=total then raise exception 'quote_discount_invalid'using errcode='22023';end if;
 if p_data?'shipping' then
  if jsonb_typeof(p_data->'shipping')is distinct from 'string' or p_data->>'shipping' not in('standard','wholesale','standard_rural')then raise exception 'quote_shipping_invalid'using errcode='22023';end if;
  shipping_value:=case p_data->>'shipping'when 'standard'then 1800 when 'wholesale'then 2400 else 4000 end;
  if p_data?'shipping_extra_cents' then
   if jsonb_typeof(p_data->'shipping_extra_cents')is distinct from 'number' or p_data->>'shipping_extra_cents'!~'^(0|[1-9][0-9]{0,8})$'then raise exception 'quote_shipping_invalid'using errcode='22023';end if;
   extra_value:=(p_data->>'shipping_extra_cents')::integer;
  end if;
 elsif p_data?'shipping_extra_cents'then raise exception 'quote_shipping_invalid'using errcode='22023';end if;
 shipping_value:=shipping_value+extra_value;
 quote_total:=total-deduction+shipping_value;
 if shipping_value>100000000 or quote_total not between 1 and 2000000000 then raise exception 'client_quote_total_limit'using errcode='22023';end if;
 if p_data->'customer_email'<>'null'::jsonb then perform app_private.record_quote_contact(p_tenant,actor,p_data->>'customer_name',p_data->>'customer_email');end if;
 select name into company from public.tenants where id=p_tenant;if (select simple_numbers_enabled from app_private.fulfillment_quote_editor_configuration where singleton)then number:='SFQ-'||lpad(nextval('app_private.fulfillment_quote_number_sequence'::regclass)::text,8,'0');else number:='Q-'||to_char(stamp at time zone 'America/Chicago','YYYYMMDD')||'-'||upper(substr(replace(quote_id::text,'-',''),1,12));end if;
 result:=jsonb_build_object('id',quote_id,'tenant_id',p_tenant,'actor_user_id',actor,'request_id',p_request,'quote_number',number,'company_name',company,'book_id',p_book,'binding_version',p_version,'price_mode',p_mode,'customer_name',p_data->>'customer_name','customer_email',p_data->'customer_email','notes',p_data->>'notes','lines',lines,'subtotal_cents',total,'currency','USD','created_at',stamp,'is_invoice',false,'stock_reserved',false,'payments_changed',false);
 if p_mode='top_tier' then result:=result||jsonb_build_object('named_sheet',named_ref);end if;
 if discount_value is not null then result:=result||jsonb_build_object('discount',discount_value);end if;
 if p_data?'shipping' then result:=result||jsonb_build_object('shipping',p_data->'shipping','shipping_cents',shipping_value);if p_data?'shipping_extra_cents' then result:=result||jsonb_build_object('shipping_extra_cents',extra_value);end if;end if;
 if discount_value is not null or p_data?'shipping' then result:=result||jsonb_build_object('discount_cents',deduction,'total_cents',quote_total);end if;
 if replaced is not null then result:=result||jsonb_build_object('replaces_quote_id',replaced);end if;
 insert into app_private.fulfillment_client_quotes(id,tenant_id,actor_user_id,request_id,quote_number,source_book_id,source_binding_version,price_mode,customer_name,customer_email,notes,lines,subtotal_cents,request_payload,result,created_at) values(quote_id,p_tenant,actor,p_request,number,p_book,p_version,p_mode,p_data->>'customer_name',p_data->>'customer_email',p_data->>'notes',lines,total,payload,result,stamp);
 if replaced is not null then insert into app_private.fulfillment_quote_revisions(tenant_id,previous_quote_id,next_quote_id,actor_user_id)values(p_tenant,replaced,quote_id,actor);end if;
 return result;
exception when lock_not_available then raise exception 'client_quote_busy' using errcode='40001';end$function$
;
CREATE OR REPLACE FUNCTION public.create_fulfillment_product_draft(p_tenant uuid, p_data jsonb, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid:=app_private.require_fulfillment_catalog_writer(p_tenant);
  family text; product_name text; product_slug text; classification text;
  item jsonb; pack_size integer; price integer; seen integer[]:='{}';
  product_id uuid; variant_id uuid; sku_value text; label_value text;
  variants jsonb:='[]'; payload jsonb; previous jsonb; result jsonb;
begin
  if p_data is null or jsonb_typeof(p_data)<>'object' or
    not (p_data ?& array['name','slug','family_code','classification','requires_age_gate','packs']) or
    p_data-array['name','slug','family_code','classification','requires_age_gate','compliance_summary','packs','specification','category'] <> '{}'::jsonb then
    raise exception 'fulfillment_product_input_invalid' using errcode='22023';
  end if;
  if p_data ? 'specification' and not app_private.valid_fulfillment_product_specification(p_data->'specification') then
    raise exception 'fulfillment_product_input_invalid' using errcode='22023';
  end if;
  if p_data ? 'category' and (jsonb_typeof(p_data->'category')<>'string' or not app_private.valid_inventory_category(p_data->>'category')) then raise exception 'inventory_category_input_invalid' using errcode='22023';end if;
  product_name:=btrim(p_data->>'name'); product_slug:=p_data->>'slug';
  family:=upper(btrim(p_data->>'family_code')); classification:=p_data->>'classification';
  if jsonb_typeof(p_data->'name')<>'string' or char_length(product_name) not between 2 and 120 or product_name ~ '[[:cntrl:]]' or
    jsonb_typeof(p_data->'slug')<>'string' or char_length(product_slug) not between 1 and 80 or product_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or
    jsonb_typeof(p_data->'family_code')<>'string' or family !~ '^[A-Z0-9][A-Z0-9._-]{0,31}$' or
    jsonb_typeof(p_data->'classification')<>'string' or classification not in ('research_only','cosmetic','supplement','prescription','compounded','other_regulated') or
    jsonb_typeof(p_data->'requires_age_gate')<>'boolean' or
    (p_data ? 'compliance_summary' and (jsonb_typeof(p_data->'compliance_summary')<>'string' or char_length(p_data->>'compliance_summary')>2000)) or
    jsonb_typeof(p_data->'packs')<>'array' then
    raise exception 'fulfillment_product_input_invalid' using errcode='22023';
  end if;
  if jsonb_array_length(p_data->'packs') not between 1 and 5 then
    raise exception 'fulfillment_product_input_invalid' using errcode='22023';
  end if;
  -- Validate the whole request before writing any product or SKU.
  for item in select value from jsonb_array_elements(p_data->'packs') loop
    if jsonb_typeof(item)<>'object' or
      item-array['units_per_pack','price_cents','inventory_only']<>'{}'::jsonb or
      jsonb_typeof(item->'units_per_pack') is distinct from 'number' or (item->>'units_per_pack') !~ '^(1|6|10|12|100)$' or
      (item ? 'inventory_only' and jsonb_typeof(item->'inventory_only') is distinct from 'boolean') or
      (case when item->'inventory_only'='true'::jsonb then item ? 'price_cents'
       else not(item ? 'price_cents') or jsonb_typeof(item->'price_cents') is distinct from 'number' or
        (item->>'price_cents') !~ '^(0|[1-9][0-9]{0,9})$' end) then
      raise exception 'fulfillment_product_input_invalid' using errcode='22023';
    end if;
    if (item->>'price_cents')::numeric>2147483647 then
      raise exception 'fulfillment_product_input_invalid' using errcode='22023';
    end if;
    pack_size:=(item->>'units_per_pack')::integer;
    if pack_size=any(seen) then raise exception 'fulfillment_product_input_invalid' using errcode='22023'; end if;
    seen:=array_append(seen,pack_size);
  end loop;
  payload:=jsonb_build_object('tenant_id',p_tenant,'data',p_data);
  previous:=app_private.begin_fulfillment_access_request(actor,p_request,'create_product_draft',payload);
  perform app_private.require_fulfillment_catalog_writer(p_tenant);
  if previous is not null then return previous||jsonb_build_object('replayed',true); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text||':product-family:'||family,0));
  perform app_private.require_fulfillment_catalog_writer(p_tenant);
  if exists(select 1 from jsonb_array_elements(p_data->'packs') p where p->>'units_per_pack'='100')
   and (p_data->>'category' is distinct from 'pharmaceuticals' or length(family)>31) then
   raise exception 'fulfillment_product_pack_invalid' using errcode='22023';end if;
  if exists(select 1 from app_private.fulfillment_product_families where tenant_id=p_tenant and family_code=family) then
    raise exception 'fulfillment_product_family_exists' using errcode='23505';
  end if;
  perform app_private.lock_inventory_catalog_writer(p_tenant,actor);
  insert into public.products(tenant_id,name,slug,classification,status,public_visible,requires_age_gate,compliance_summary)
    values(p_tenant,product_name,product_slug,classification,'draft',false,(p_data->>'requires_age_gate')::boolean,p_data->>'compliance_summary')
    returning id into product_id;
  insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by)
    values(product_id,p_tenant,family,actor);
  for item in select value from jsonb_array_elements(p_data->'packs') order by (value->>'units_per_pack')::integer loop
    pack_size:=(item->>'units_per_pack')::integer;
    -- Zero is a storage placeholder, never a supplied or approved sale price.
    price:=case when item->'inventory_only'='true'::jsonb then 0 else (item->>'price_cents')::integer end;
    sku_value:=family||case when pack_size=1 then '-S1' else '-K'||pack_size::text end;
    label_value:=case when pack_size=1 then 'Single' when pack_size=100 then 'Box of 100' else 'Kit of '||pack_size::text end;
    insert into public.product_variants(tenant_id,product_id,sku,name,price_cents,currency,status,public_visible)
      values(p_tenant,product_id,sku_value,label_value,price,'USD','hidden',false) returning id into variant_id;
    insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by,inventory_only)
      values(variant_id,product_id,pack_size,sku_value,actor,coalesce((item->>'inventory_only')::boolean,false));
    variants:=variants||jsonb_build_array(jsonb_build_object('variant_id',variant_id,'sku',sku_value,
      'units_per_pack',pack_size,'name',label_value,'price_cents',price,'currency','USD','status','hidden')||
      case when item->'inventory_only'='true'::jsonb then '{"inventory_only":true}'::jsonb else '{}'::jsonb end);
  end loop;
  if p_data ? 'specification' then
    insert into app_private.fulfillment_product_specifications(product_id,tenant_id,actor_user_id,request_id,specification)
      values(product_id,p_tenant,actor,p_request,p_data->'specification');
  end if;
  result:=jsonb_build_object('product_id',product_id,'family_code',family,'status','draft','variants',variants,'replayed',false)||
    case when p_data ? 'specification' then jsonb_build_object('specification',p_data->'specification') else '{}'::jsonb end;
  if p_data ? 'category' then
    result:=result||jsonb_build_object('item_settings',public.save_fulfillment_item_settings(p_tenant,product_id,p_data->>'category',
    case when p_data->>'category' in ('medical-supplies','cosmetics') then 'taxable' else 'review' end,null,0,null,p_request));
  end if;
  insert into app_private.fulfillment_product_events(tenant_id,product_id,actor_user_id,request_id,action,details)
    values(p_tenant,product_id,actor,p_request,'draft_product_created',jsonb_build_object('input',p_data,'result',result));
  return app_private.finish_fulfillment_access_request(actor,p_request,'create_product_draft',payload,result);
end $function$
;
CREATE OR REPLACE FUNCTION public.preview_fulfillment_package_repack(p_owner uuid, p_custodian uuid, p_location uuid, p_batch uuid, p_package_count integer, p_target_size integer, p_target_count integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  receipt app_private.fulfillment_package_receipts; batch public.batches;
  balance public.fulfillment_stock_balances; quality app_private.fulfillment_package_quality_events;
  family text; source_sku text; source_size integer; output_variant uuid; output_sku text;
  contents bigint; target_count integer; singles integer; outputs jsonb:='[]';
begin
  if p_batch is null or p_package_count is null or p_package_count<1 or
    p_target_size is null or p_target_size not in (1,6,10,12,100) or
    (p_target_count is not null and p_target_count<1) then
    raise exception 'fulfillment_repack_input_invalid' using errcode='22023'; end if;
  select * into receipt from app_private.fulfillment_package_receipts where batch_id=p_batch
    and owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if not found then raise exception 'fulfillment_repack_original_receipt_required' using errcode='23514'; end if;
  -- Same batch-before-balance lock order as checkout. Locks only stabilize this
  -- read; they do NOT reserve anything after this transaction ends.
  select * into batch from public.batches where id=p_batch for share;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if batch.id is null or batch.tenant_id<>p_owner or batch.deleted_at is not null or
    batch.variant_id is distinct from receipt.variant_id or batch.status<>'available' or
    batch.expires_at is null or batch.expires_at<=current_date or receipt.expired_at_receipt then
    raise exception 'fulfillment_repack_source_unavailable' using errcode='23514'; end if;
  select * into quality from app_private.fulfillment_package_quality_events
    where receipt_id=receipt.id and batch_id=batch.id and decision='release';
  if not found then raise exception 'fulfillment_repack_quality_release_required' using errcode='23514'; end if;
  select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=batch.id for share;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if balance.id is null or batch.quantity_available<p_package_count or balance.quantity_on_hand<p_package_count then
    raise exception 'fulfillment_repack_insufficient_source' using errcode='23514'; end if;
  -- Conservative first scope: reject the entire batch if any live reservation
  -- exists, even if some packages are free. Expiry alone does not release one.
  if exists(select 1 from public.order_inventory_reservations where batch_id=batch.id and status in ('reserved','allocated')) then
    raise exception 'fulfillment_repack_reserved_source' using errcode='23514'; end if;
  select f.family_code,v.sku,vp.units_per_pack into family,source_sku,source_size
    from public.product_variants v join public.products p on p.id=v.product_id
      join app_private.fulfillment_product_families f on f.product_id=p.id
      join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id and vp.product_id=p.id
    where v.id=receipt.variant_id and p.id=batch.product_id and p.tenant_id=p_owner and v.tenant_id=p_owner
      and p.deleted_at is null and v.deleted_at is null and p.status in ('active','draft') and v.status in ('active','hidden')
      and vp.units_per_pack=receipt.units_per_pack and vp.sku=receipt.sku and v.sku=receipt.sku
    for share of p,v;
  if not found then raise exception 'fulfillment_repack_pack_unavailable' using errcode='23514'; end if;
  if source_size=p_target_size then raise exception 'fulfillment_repack_unchanged_pack' using errcode='23514'; end if;
  contents:=p_package_count::bigint*source_size;
  if contents>2147483647 then raise exception 'fulfillment_repack_too_large' using errcode='22023'; end if;
  target_count:=coalesce(p_target_count,(contents/p_target_size)::integer);
  if target_count<1 or target_count::bigint*p_target_size>contents or (p_target_size=1 and target_count<>contents) then
    raise exception 'fulfillment_repack_contents_invalid' using errcode='23514'; end if;
  singles:=(contents-target_count::bigint*p_target_size)::integer;
  select v.id,v.sku into output_variant,output_sku
    from public.product_variants v join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id
    where vp.product_id=batch.product_id and vp.units_per_pack=p_target_size and v.product_id=batch.product_id
      and v.tenant_id=p_owner and v.deleted_at is null and v.status in ('active','hidden') and v.sku=vp.sku for share of v;
  if not found then raise exception 'fulfillment_repack_target_pack_required' using errcode='23514'; end if;
  outputs:=jsonb_build_array(jsonb_build_object('variant_id',output_variant,'sku',output_sku,'units_per_pack',p_target_size,'package_count',target_count));
  if singles>0 then
    select v.id,v.sku into output_variant,output_sku
      from public.product_variants v join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id
      where vp.product_id=batch.product_id and vp.units_per_pack=1 and v.product_id=batch.product_id
        and v.tenant_id=p_owner and v.deleted_at is null and v.status in ('active','hidden') and v.sku=vp.sku for share of v;
    if not found then raise exception 'fulfillment_repack_single_pack_required' using errcode='23514'; end if;
    outputs:=outputs||jsonb_build_array(jsonb_build_object('variant_id',output_variant,'sku',output_sku,'units_per_pack',1,'package_count',singles));
  end if;
  -- Manager/capability revocation while waiting on any stock or variant lock
  -- must fail, not expose an eligible plan under an old authorization snapshot.
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  return jsonb_build_object('preview_only',true,'inventory_changed',false,'owner_tenant_id',p_owner,
    'custodian_provider_id',p_custodian,'location_id',p_location,'product_id',batch.product_id,'family_code',family,
    'source',jsonb_build_object('receipt_id',receipt.id,'batch_id',batch.id,'variant_id',receipt.variant_id,
      'sku',source_sku,'units_per_pack',source_size,'package_count',p_package_count,
      'batch_quantity_available',batch.quantity_available,'source_quantity_available',balance.quantity_on_hand,
      'batch_updated_at',batch.updated_at,'balance_version',balance.version,'quality_event_id',quality.id,
      'supplier_lot_number',receipt.supplier_lot_number,'manufactured_at',receipt.manufactured_at,'expires_at',receipt.expires_at),
    'input_item_count',contents,'output_item_count',contents,'outputs',outputs,
    'remaining_source_packages',balance.quantity_on_hand-p_package_count);
end $function$
;
CREATE OR REPLACE FUNCTION public.preview_fulfillment_repack_reconciliation(p_owner uuid, p_custodian uuid, p_location uuid, p_work uuid, p_expected_version integer, p_counts jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  work app_private.fulfillment_repack_work; batch public.batches; balance public.fulfillment_stock_balances;
  receipt app_private.fulfillment_package_receipts; quality app_private.fulfillment_package_quality_events;
  incident app_private.fulfillment_repack_work_events;
  size_value integer; count_value integer; counted bigint:=0; contents bigint;
  family text; output_variant uuid; output_sku text; hold_status text;
  outputs jsonb:='[]'::jsonb; normalized jsonb:='{}'::jsonb;
begin
  if p_work is null or p_expected_version is null or p_expected_version<1 or p_counts is null or
    jsonb_typeof(p_counts)<>'object' or not(p_counts ?& array['1','6','10','12']) or
    p_counts-array['1','6','10','12','100']<>'{}'::jsonb then
    raise exception 'fulfillment_reconciliation_counts_invalid' using errcode='22023'; end if;
  foreach size_value in array (case when p_counts ? '100' then array[1,6,10,12,100] else array[1,6,10,12] end) loop
    if jsonb_typeof(p_counts->size_value::text)<>'number' or
      (p_counts->>size_value::text)!~'^(0|[1-9][0-9]*)$' or
      (p_counts->>size_value::text)::numeric>2147483647 then
      raise exception 'fulfillment_reconciliation_counts_invalid' using errcode='22023'; end if;
    count_value:=(p_counts->>size_value::text)::integer;
    normalized:=normalized||jsonb_build_object(size_value::text,count_value);
    counted:=counted+count_value::bigint*size_value;
  end loop;
  select * into work from app_private.fulfillment_repack_work where id=p_work and owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if not found then raise exception 'fulfillment_repack_work_unavailable' using errcode='23514'; end if;
  -- Same parent -> balance -> work order as mutations. These shared locks last
  -- only through this read; the durable incident hold is what protects goods.
  select * into batch from public.batches where id=work.source_batch_id for share;
  select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=batch.id for share;
  select * into work from app_private.fulfillment_repack_work where id=p_work for share;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if work.status<>'staged' or not work.requires_reconciliation then
    raise exception 'fulfillment_reconciliation_exception_required' using errcode='23514'; end if;
  if work.version<>p_expected_version then raise exception 'fulfillment_repack_work_changed' using errcode='40001'; end if;
  select * into incident from app_private.fulfillment_repack_work_events where work_id=work.id and event_type='exception_reported';
  if incident.id is null or incident.to_version<>work.version or
    incident.evidence->'result'->>'work_id' is distinct from work.id::text then
    raise exception 'fulfillment_repack_work_exception_unbound' using errcode='23514'; end if;
  select * into receipt from app_private.fulfillment_package_receipts where id=work.source_receipt_id
    and batch_id=batch.id and owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  select * into quality from app_private.fulfillment_package_quality_events where receipt_id=receipt.id and batch_id=batch.id and decision='release';
  if receipt.id is null or quality.id is null or quality.id::text is distinct from work.plan_at_stage->'source'->>'quality_event_id' or
    batch.tenant_id is distinct from p_owner or batch.deleted_at is not null or batch.product_id::text is distinct from work.plan_at_stage->>'product_id' or
    batch.variant_id is distinct from receipt.variant_id or batch.expires_at is distinct from receipt.expires_at or
    batch.manufactured_at is distinct from receipt.manufactured_at or batch.status not in ('held','recalled','expired') or
    batch.quantity_available is distinct from work.source_quantity or balance.id is null or
    balance.quantity_on_hand is distinct from work.source_quantity or balance.version is distinct from work.source_balance_version then
    raise exception 'fulfillment_reconciliation_source_changed' using errcode='23514'; end if;
  if exists(select 1 from public.fulfillment_stock_balances where batch_id=batch.id and id<>balance.id and quantity_on_hand>0) or
    exists(select 1 from public.order_inventory_reservations where batch_id=batch.id and status in ('reserved','allocated')) or
    exists(select 1 from public.fulfillment_transfer_lines line join public.fulfillment_transfers transfer on transfer.id=line.transfer_id
      where line.batch_id=batch.id and transfer.status in ('requested','dispatched','exception')) then
    raise exception 'fulfillment_reconciliation_source_busy' using errcode='23514'; end if;
  -- Review ALL packages held by staging, not just those originally planned for
  -- conversion. No implicit write-off, surplus creation or cross-lot merge.
  contents:=work.source_quantity::bigint*receipt.units_per_pack;
  if contents>2147483647 then raise exception 'fulfillment_reconciliation_too_large' using errcode='22023'; end if;
  if counted<>contents or counted<1 then raise exception 'fulfillment_reconciliation_contents_mismatch' using errcode='23514'; end if;
  select f.family_code into family from public.products p
    join public.product_variants v on v.product_id=p.id
    join app_private.fulfillment_product_families f on f.product_id=p.id
    join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id and vp.product_id=p.id
    where p.id=batch.product_id and p.tenant_id=p_owner and v.id=receipt.variant_id and v.tenant_id=p_owner
      and p.deleted_at is null and v.deleted_at is null and p.status in ('active','draft') and v.status in ('active','hidden')
      and vp.units_per_pack=receipt.units_per_pack and vp.sku=receipt.sku and v.sku=receipt.sku for share of p,v;
  if not found then raise exception 'fulfillment_reconciliation_pack_unavailable' using errcode='23514'; end if;
  -- A later independent hold timestamp is reported, never silently cleared.
  -- Recalled/expired roots remain at least as restrictive in any proposal.
  hold_status:=case when batch.status='recalled' then 'recalled'
    when batch.status='expired' or batch.expires_at is null or batch.expires_at<=current_date then 'expired' else 'held' end;
  foreach size_value in array (case when p_counts ? '100' then array[1,6,10,12,100] else array[1,6,10,12] end) loop
    count_value:=(normalized->>size_value::text)::integer;
    if count_value=0 then continue; end if;
    select v.id,v.sku into output_variant,output_sku from public.product_variants v
      join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id
      where vp.product_id=batch.product_id and vp.units_per_pack=size_value and v.product_id=batch.product_id
        and v.tenant_id=p_owner and v.deleted_at is null and v.status in ('active','hidden') and v.sku=vp.sku for share of v;
    if not found then raise exception 'fulfillment_reconciliation_output_pack_required' using errcode='23514'; end if;
    outputs:=outputs||jsonb_build_array(jsonb_build_object('variant_id',output_variant,'sku',output_sku,'units_per_pack',size_value,
      'package_count',count_value,'item_count',count_value::bigint*size_value,'required_hold_status',hold_status,'quantity_available',0));
  end loop;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  return jsonb_build_object('preview_only',true,'inventory_changed',false,'reconciliation_saved',false,'resolution_supported',false,
    'quality_release_supported',false,'requires_reconciliation',true,'owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'work_id',work.id,'work_version',work.version,'exception_event_id',incident.id,'reason',incident.evidence->'report'->>'reason',
    'product_id',batch.product_id,'family_code',family,'source',jsonb_build_object('receipt_id',receipt.id,'batch_id',batch.id,
      'variant_id',receipt.variant_id,'sku',receipt.sku,'units_per_pack',receipt.units_per_pack,'package_count',work.source_quantity,
      'item_count',contents,'historical_quality_event_id',quality.id,'supplier_lot_number',receipt.supplier_lot_number,
      'manufactured_at',receipt.manufactured_at,'expires_at',receipt.expires_at,'current_status',batch.status,
      'current_batch_updated_at',batch.updated_at,'held_batch_updated_at_at_stage',work.held_batch_updated_at,'balance_version',balance.version),
    'observed_counts',normalized,'counted_item_count',counted,'required_hold_status',hold_status,'proposed_outputs',outputs);
end $function$
;
CREATE OR REPLACE FUNCTION public.register_priced_company_product(p_tenant uuid, p_book uuid, p_version integer, p_request uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_company_product_manager(p_tenant);payload jsonb;replay jsonb;binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;ri integer;wi integer;r jsonb;w jsonb;source jsonb;pack jsonb;key text;n integer;seen integer[]:='{}';amount bigint;packs jsonb:='[]';input jsonb;draft jsonb;result jsonb;family text;v jsonb;variants jsonb:='[]';
begin
 if p_book is null or p_request is null or p_version is null or p_version not between 1 and 2147483646 or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>10000
 or (select array_agg(k order by k) from jsonb_object_keys(p_data) k) is distinct from array['category','classification','packs','requires_age_gate','retail_index','reviewed','unit_label','wholesale_index']
 or p_data->'reviewed' is distinct from 'true'::jsonb or not app_private.valid_inventory_category(p_data->>'category')
 or p_data->>'classification' not in ('research_only','cosmetic','supplement','prescription','compounded','other_regulated') or jsonb_typeof(p_data->'classification') is distinct from 'string'
 or jsonb_typeof(p_data->'requires_age_gate') is distinct from 'boolean' or jsonb_typeof(p_data->'unit_label') is distinct from 'string' or length(p_data->>'unit_label') not between 1 and 50 or p_data->>'unit_label'<>btrim(p_data->>'unit_label') or p_data->>'unit_label'~'[[:cntrl:]]'
 or jsonb_typeof(p_data->'packs') is distinct from 'array' or jsonb_array_length(p_data->'packs') not between 1 and 5 then raise exception 'priced_product_input_invalid' using errcode='22023';end if;
 foreach key in array array['retail_index','wholesale_index'] loop
  if p_data->key='null'::jsonb then continue;end if;
  if jsonb_typeof(p_data->key) is distinct from 'number' or p_data->>key !~ '^(0|[1-9][0-9]{0,2})$' then raise exception 'priced_product_index_invalid' using errcode='22023';end if;
 end loop;
 ri:=(p_data->>'retail_index')::integer;wi:=(p_data->>'wholesale_index')::integer;if ri is null and wi is null then raise exception 'priced_product_index_required' using errcode='22023';end if;
 payload:=jsonb_build_object('tenant',p_tenant,'book',p_book,'version',p_version,'data',p_data);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'register_priced_product',payload);perform app_private.require_company_product_manager(p_tenant,true);if replay is not null then return replay;end if;
 if not pg_try_advisory_xact_lock(hashtextextended('company_price_revision',0)) then raise exception 'priced_product_busy' using errcode='40001';end if;
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_tenant for update nowait;
 if binding.status is distinct from 'active' or binding.book_id is distinct from p_book or binding.version is distinct from p_version then raise exception 'approved_prices_changed' using errcode='40001';end if;
 select * into book from app_private.fulfillment_selling_price_books where id=p_book;
 r:=case when ri is not null then book.retail_rows->ri end;w:=case when wi is not null then book.wholesale_rows->wi end;
 if (ri is not null and (r is null or coalesce(r->>'catalog_status','active')<>'active')) or (wi is not null and (w is null or coalesce(w->>'catalog_status','active')<>'active')) then raise exception 'priced_product_unavailable' using errcode='23514';end if;
 if exists(select 1 from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_tenant and ((ri is not null and retail_index=ri) or (wi is not null and wholesale_index=wi))) then raise exception 'priced_product_already_registered' using errcode='23505';end if;
 source:=coalesce(r,w);family:='C-'||upper(substr(md5(p_tenant::text||':'||coalesce(ri::text,'-')||':'||coalesce(wi::text,'-')),1,20));
 for pack in select value from jsonb_array_elements(p_data->'packs') loop
  if jsonb_typeof(pack) is distinct from 'number' or pack::text !~ '^(1|6|10|12|100)$' then raise exception 'priced_product_pack_invalid' using errcode='22023';end if;
  n:=pack::text::integer;if n=100 and p_data->>'category' is distinct from 'pharmaceuticals' then raise exception 'priced_product_pack_invalid' using errcode='22023';end if;if n=any(seen) then raise exception 'priced_product_pack_invalid' using errcode='22023';end if;seen:=array_append(seen,n);key:=case n when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' when 100 then 'hundred' end;
  amount:=coalesce(nullif((r->'prices'->>key)::bigint,0),nullif((w->'tier_2'->>key)::bigint,0),nullif((w->'tier_3'->>key)::bigint,0));
  if amount is null or amount not between 1 and 100000000 then raise exception 'priced_product_pack_unquoted' using errcode='23514';end if;
  packs:=packs||jsonb_build_array(jsonb_build_object('units_per_pack',n,'price_cents',amount));
 end loop;
 input:=jsonb_build_object('name',source->>'name','family_code',family,'slug',lower(family)||'-'||p_request::text,'classification',p_data->>'classification','category',p_data->>'category','requires_age_gate',p_data->'requires_age_gate','compliance_summary','','packs',packs);
 if length(coalesce(source->>'specification',''))>=2 then input:=input||jsonb_build_object('specification',jsonb_build_object('text',source->>'specification','source_reference','Approved price book '||p_book::text));end if;
 draft:=public.create_fulfillment_product_draft(p_tenant,input,md5(p_request::text||':priced-product:'||p_tenant::text)::uuid);
 for v in select value from jsonb_array_elements(draft->'variants') loop
  update public.product_variants set name=case when (v->>'units_per_pack')::integer=1 then p_data->>'unit_label' when (v->>'units_per_pack')::integer=100 then 'Box of 100' else 'Kit of '||(v->>'units_per_pack')||' · '||(p_data->>'unit_label') end where id=(v->>'variant_id')::uuid and tenant_id=p_tenant;
  select v||jsonb_build_object('name',name) into v from public.product_variants where id=(v->>'variant_id')::uuid;variants:=variants||jsonb_build_array(v);
  insert into app_private.fulfillment_selling_price_variants(variant_id,seller_tenant_id,book_id,retail_index,wholesale_index,pack_count,approval_reference) values((v->>'variant_id')::uuid,p_tenant,p_book,ri,wi,(v->>'units_per_pack')::integer,'Reviewed existing price-sheet product registration');
 end loop;
 draft:=jsonb_set(draft,'{variants}',variants);
 result:=jsonb_build_object('tenant_id',p_tenant,'actor_user_id',actor,'request_id',p_request,'book_id',p_book,'binding_version',p_version,'retail_index',ri,'wholesale_index',wi,'unit_label',p_data->>'unit_label','product',draft,'source_snapshot',jsonb_build_object('retail',r,'wholesale',w),'inventory_received',false,'prices_changed',false,'existing_orders_changed',false);
 insert into app_private.fulfillment_priced_product_registrations(tenant_id,actor_user_id,request_id,product_id,source_book_id,retail_index,wholesale_index,payload,result) values(p_tenant,actor,p_request,(draft->>'product_id')::uuid,p_book,ri,wi,payload,result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'register_priced_product',payload,result);
exception when lock_not_available then raise exception 'priced_product_busy' using errcode='40001';end$function$
;
CREATE OR REPLACE FUNCTION public.save_company_price_revision(p_seller uuid, p_book uuid, p_binding_version integer, p_request uuid, p_change jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_company_price_manager(p_seller,true);
 binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;
 profile app_private.fulfillment_company_cost_profiles;payload jsonb;replay jsonb;result jsonb;
 ri integer;wi integer;cost integer;cost_version integer;profile_key_value text;retail jsonb;wholesale jsonb;costs jsonb;
 idx integer;section text;row_old jsonb;row_new jsonb;k text;prices jsonb;rules jsonb;calculated jsonb;
 new_book uuid;new_version integer;next_binding integer;changed boolean;is_supplier boolean;
begin
 if p_book is null or p_request is null or p_binding_version is null or p_binding_version not between 1 and 2147483646
  or jsonb_typeof(p_change) is distinct from 'object' or length(p_change::text)>50000
  or (select array_agg(key order by key) from jsonb_object_keys(p_change) key) is distinct from array['behavior','cost_cents','cost_version','retail','retail_index','rules','wholesale','wholesale_index']
  or coalesce(p_change->>'behavior','') not in('recalculate','keep','manual')
 then raise exception 'company_price_edit_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('seller',p_seller,'book',p_book,'binding_version',p_binding_version,'change',p_change);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'company_price_revision',payload);
 perform app_private.require_company_price_manager(p_seller,true);
 if replay is not null then return replay;end if;
 -- Serialize revisions with shared-book forks; row locks also exclude non-editor assignments.
 perform pg_advisory_xact_lock(hashtextextended('company_price_revision',0));
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_seller for update nowait;
 if binding.book_id is distinct from p_book or binding.version<>p_binding_version then raise exception 'company_prices_changed' using errcode='40001';end if;
 perform app_private.require_company_price_manager(p_seller,true);
 select * into book from app_private.fulfillment_selling_price_books where id=p_book;
 foreach k in array array['retail_index','wholesale_index','cost_version','cost_cents'] loop
  if p_change->k='null'::jsonb and k<>'cost_version' then continue;end if;
  if jsonb_typeof(p_change->k) is distinct from 'number' or p_change->>k !~ '^(0|[1-9][0-9]{0,9})$' then raise exception 'company_price_edit_invalid' using errcode='22023';end if;
 end loop;
 ri:=(p_change->>'retail_index')::integer;wi:=(p_change->>'wholesale_index')::integer;
 cost:=(p_change->>'cost_cents')::integer;cost_version:=(p_change->>'cost_version')::integer;
 if (ri is null and wi is null) or ri not between 0 and 999 or wi not between 0 and 999 or cost not between 1 and 1000000000 or cost_version not between 0 and 2147483646
  or (p_change->>'behavior'='recalculate' and cost is null)
  or (ri is null) is distinct from (p_change->'retail'='null'::jsonb) or (wi is null) is distinct from (p_change->'wholesale'='null'::jsonb)
  or jsonb_typeof(p_change->'rules') is distinct from 'object'
  or (select array_agg(key order by key) from jsonb_object_keys(p_change->'rules') key) is distinct from array['materials','retail','tier_2','tier_3']
 then raise exception 'company_price_edit_invalid' using errcode='22023';end if;
 profile_key_value:=coalesce(ri::text,'-')||':'||coalesce(wi::text,'-');
 select * into profile from app_private.fulfillment_company_cost_profiles where seller_tenant_id=p_seller and profile_key=profile_key_value for update;
 if coalesce(profile.version,0)<>cost_version then raise exception 'company_cost_changed' using errcode='40001';end if;
 if exists(select 1 from app_private.fulfillment_company_cost_profiles where seller_tenant_id=p_seller and profile_key<>profile_key_value
  and (retail_index=ri or wholesale_index=wi)) then raise exception 'company_cost_mapping_exists' using errcode='23514';end if;
 retail:=book.retail_rows;wholesale:=book.wholesale_rows;
 foreach section in array array['retail','wholesale'] loop
  idx:=case section when 'retail' then ri else wi end;
  if idx is null then continue;end if;
  row_old:=case section when 'retail' then retail->idx else wholesale->idx end;row_new:=p_change->section;
  if row_old is null or jsonb_typeof(row_new) is distinct from 'object'
   or (select array_agg(key order by key) from jsonb_object_keys(row_new) key) is distinct from
    (case when section='retail' and row_old ? 'material_prices' then array['material_prices','name','prices','source_code','specification']
     when section='retail' then array['name','prices','source_code','specification'] else array['name','source_code','specification','tier_2','tier_3'] end)
   or row_new->'source_code' is distinct from row_old->'source_code' or row_new->'name' is distinct from row_old->'name' or row_new->'specification' is distinct from row_old->'specification'
  then raise exception 'company_product_identity_changed' using errcode='40001';end if;
  foreach k in array (case when section='retail' and row_old ? 'material_prices' then array['prices','material_prices'] when section='retail' then array['prices'] else array['tier_2','tier_3'] end) loop
   prices:=row_new->k;
   if jsonb_typeof(prices) is distinct from 'object' or
    (select array_agg(key order by key) from jsonb_object_keys(prices) key) is distinct from
      (case when k='material_prices' then array['six','twelve'] when row_new->k ? 'hundred' then array['hundred','single','six','ten','twelve'] else array['single','six','ten','twelve'] end)
    or exists(select 1 from jsonb_each(prices) e where
     (e.value='null'::jsonb) is distinct from (row_old->k->e.key='null'::jsonb) or
     (e.value<>'null'::jsonb and (jsonb_typeof(e.value)<>'number' or e.value::text !~ '^[1-9][0-9]{0,9}$' or e.value::text::numeric>1000000000)))
   then raise exception 'company_pack_price_invalid' using errcode='22023';end if;
   if p_change->>'behavior'='keep' and prices is distinct from row_old->k then raise exception 'company_keep_prices_mismatch' using errcode='22023';end if;
   rules:=p_change->'rules'->(case when k='prices' then 'retail' when k='material_prices' then 'materials' else k end);
   if cost is null then
    if rules is distinct from 'null'::jsonb then raise exception 'company_cost_required' using errcode='22023';end if;
   else
    calculated:=app_private.company_price_rules(cost,rules,prices,k='material_prices');
    if calculated is distinct from prices then raise exception 'company_formula_preview_changed' using errcode='22023';end if;
    if p_change->>'behavior'='recalculate' and profile.profile_key is not null and profile.cost_cents is not null and rules is distinct from
     profile.rules->(case when k='prices' then 'retail' when k='material_prices' then 'materials' else k end)
    then raise exception 'company_saved_formula_changed' using errcode='40001';end if;
   end if;
   row_old:=jsonb_set(row_old,array[k],prices);
  end loop;
  if section='retail' then retail:=jsonb_set(retail,array[idx::text],row_old);else wholesale:=jsonb_set(wholesale,array[idx::text],row_old);end if;
 end loop;
 if (ri is null and (p_change->'rules'->'retail'<>'null'::jsonb or p_change->'rules'->'materials'<>'null'::jsonb))
  or (wi is null and (p_change->'rules'->'tier_2'<>'null'::jsonb or p_change->'rules'->'tier_3'<>'null'::jsonb)) then raise exception 'company_formula_scope_invalid' using errcode='22023';end if;
 is_supplier:=exists(select 1 from public.fulfillment_provider_accounts where operator_tenant_id=p_seller);
 costs:=case when is_supplier and binding.owner_tenant_id=p_seller then book.cost_references else '[]'::jsonb end;
 if is_supplier and ri is not null and cost is not null then
  if costs->ri is null then raise exception 'company_cost_source_missing' using errcode='23514';end if;
  costs:=jsonb_set(costs,array[ri::text,'actual_cost_ten_cents'],to_jsonb(cost));
 end if;
 changed:=retail is distinct from book.retail_rows or wholesale is distinct from book.wholesale_rows or costs is distinct from book.cost_references;
 new_book:=p_book;next_binding:=binding.version;
 if changed then
  new_book:=gen_random_uuid();select coalesce(max(version),0)+1 into new_version from app_private.fulfillment_selling_price_books where owner_tenant_id=p_seller;
  insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,currency,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)
   values(new_book,p_seller,new_version,book.currency,retail,wholesale,costs,book.source_sha256,'Authorized company price revision',actor);
  if binding.owner_tenant_id=p_seller then
   perform 1 from app_private.fulfillment_selling_price_sellers where book_id=p_book and owner_tenant_id=p_seller order by seller_tenant_id for update nowait;
   update app_private.fulfillment_selling_price_variants l set book_id=new_book,version=l.version+1,approval_reference='Authorized company price revision'
    where l.book_id=p_book and exists(select 1 from app_private.fulfillment_selling_price_sellers s where s.seller_tenant_id=l.seller_tenant_id and s.book_id=p_book and s.owner_tenant_id=p_seller);
   update app_private.fulfillment_selling_price_sellers set book_id=new_book,version=version+1,approval_reference='Authorized company price revision' where book_id=p_book and owner_tenant_id=p_seller;
   update app_private.fulfillment_client_selling_prices a set book_id=new_book,version=a.version+1,updated_by=actor,updated_at=clock_timestamp()
    where a.book_id=p_book and exists(select 1 from public.fulfillment_provider_accounts p where p.id=a.provider_id and p.operator_tenant_id=p_seller);
  else
   update app_private.fulfillment_selling_price_variants set book_id=new_book,version=version+1,approval_reference='Company-owned selling prices' where seller_tenant_id=p_seller and book_id=p_book;
   update app_private.fulfillment_selling_price_sellers set book_id=new_book,owner_tenant_id=p_seller,version=version+1,approval_reference='Company-owned selling prices' where seller_tenant_id=p_seller;
  end if;
  next_binding:=binding.version+1;
 end if;
 insert into app_private.fulfillment_company_cost_profiles(seller_tenant_id,profile_key,retail_index,wholesale_index,cost_cents,rules,version,updated_by)
 values(p_seller,profile_key_value,ri,wi,cost,p_change->'rules',cost_version+1,actor)
 on conflict(seller_tenant_id,profile_key) do update set cost_cents=excluded.cost_cents,rules=excluded.rules,version=excluded.version,updated_by=actor,updated_at=clock_timestamp();
 result:=jsonb_build_object('seller_tenant_id',p_seller,'actor_user_id',actor,'request_id',p_request,'previous_book_id',p_book,'book_id',new_book,'binding_version',next_binding,'cost_version',cost_version+1,
  'invoices_changed',false,'stock_changed',false,'payments_changed',false,'change',p_change);
 insert into app_private.fulfillment_selling_price_events(actor_user_id,request_id,owner_tenant_id,event_kind,payload,result)
  values(actor,p_request,p_seller,'company_price_revision',payload,result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'company_price_revision',payload,result);
exception when lock_not_available then raise exception 'company_prices_busy' using errcode='40001';end$function$
;
commit;
