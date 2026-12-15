-- Scoped named Top Tier checkout. Historical proof and all canonical stock/payment gates remain.
begin;
do $guard$begin
if md5(pg_get_functiondef('app_private.approved_selling_variant_price(uuid,uuid,text)'::regprocedure))<>'f70e0d121695e339df6c7cdb49891243' then raise exception 'top_tier_pos_price_predecessor_changed';end if;
if md5(pg_get_functiondef('app_private.assert_approved_pos_header(jsonb)'::regprocedure))<>'7199c2e4218d1a36ad6e7ffb4dfce8da' then raise exception 'top_tier_pos_header_predecessor_changed';end if;
if md5(pg_get_functiondef('public.pos_quote_approved(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,text,uuid,integer,integer,uuid)'::regprocedure))<>'6495d9bccc851a5c451d0dccf5211009' then raise exception 'top_tier_pos_quote_predecessor_changed';end if;
if md5(pg_get_functiondef('public.pos_quote_with_shipping(uuid,uuid,uuid,text,text,text,jsonb,integer,integer,jsonb,uuid,text,uuid,integer,integer,uuid)'::regprocedure))<>'4dd8d12df5d9e1252bb246d54afc1b30' then raise exception 'top_tier_pos_shipping_predecessor_changed';end if;
if md5(pg_get_functiondef('public.read_approved_pos_prices(uuid)'::regprocedure))<>'02fa9be77b469be83275b8549ef7aa6f' then raise exception 'top_tier_pos_read_predecessor_changed';end if;
if md5(pg_get_functiondef('app_private.assert_approved_pos_lines()'::regprocedure))<>'20585a11f8fdd534691381e4d46e2495' then raise exception 'top_tier_pos_lines_predecessor_changed';end if;
if md5(pg_get_functiondef('public.read_approved_pos_quote_receipt(uuid,uuid)'::regprocedure))<>'be544aa131dafeea16b561233a707cb7' then raise exception 'top_tier_pos_receipt_predecessor_changed';end if;
end$guard$;
alter table public.pos_quotes drop constraint pos_quotes_selling_price_mode_check;alter table public.pos_quotes add constraint pos_quotes_selling_price_mode_check check(selling_price_mode in('retail','tier_2','tier_3','top_tier'));
alter table app_private.fulfillment_approved_pos_quotes drop constraint fulfillment_approved_pos_quotes_price_mode_check;alter table app_private.fulfillment_approved_pos_quotes add constraint fulfillment_approved_pos_quotes_price_mode_check check(price_mode in('retail','tier_2','tier_3','top_tier'));

create function app_private.lock_named_price_sheet_revision()returns trigger language plpgsql security definer set search_path=''as $$begin
 if not pg_try_advisory_xact_lock(hashtextextended('named-price-sheet:'||new.owner_tenant_id::text||':'||new.plan_key,0))then raise exception 'named_price_revision_busy'using errcode='40001';end if;return new;end$$;
revoke all on function app_private.lock_named_price_sheet_revision()from public,anon,authenticated,service_role;
create trigger serialize_named_price_sheet_revision before insert on app_private.fulfillment_named_price_sheets for each row execute function app_private.lock_named_price_sheet_revision();
create function app_private.approved_top_tier_variant_price(p_seller uuid,p_variant uuid)returns jsonb language plpgsql stable security definer set search_path='' as $$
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
 key:=case link.pack_count when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' end;amount:=(chosen->'row'->'prices'->>key)::bigint;
 if amount is null or amount not between 1 and 1000000000 then return null;end if;
 return jsonb_build_object('book_id',book.id,'book_version',book.version,'link_version',link.version,'price_mode','top_tier','pack_count',link.pack_count,'offer_kind','standard','unit_price_cents',amount,'named_source_index',chosen->'index','named_sheet',jsonb_build_object('owner_tenant_id',source_owner,'plan_key','top-tier','version',sheet.version,'source_sha256',sheet.source_sha256));
end$$;
revoke all on function app_private.approved_top_tier_variant_price(uuid,uuid)from public,anon,authenticated,service_role;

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
 pack_key:=case link.pack_count when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' end;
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
CREATE OR REPLACE FUNCTION public.read_approved_pos_prices(p_seller uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_fulfillment_actor();binding app_private.fulfillment_selling_price_sellers;
 book app_private.fulfillment_selling_price_books; can_view_costs boolean:=false;
begin
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_seller;
 if binding.seller_tenant_id is null then
  if not(app_private.has_fulfillment_client_capability(actor,p_seller,'client.sales.create') or
   app_private.has_fulfillment_client_capability(actor,p_seller,'client.pos.checkout') or
   app_private.has_fulfillment_client_capability(actor,p_seller,'client.pricing.manage')) then
   perform app_private.require_pricing_cost_manager(p_seller);
  end if;
  return jsonb_build_object('configured',false,'seller_tenant_id',p_seller);
 end if;
 perform app_private.require_selling_price_staff(p_seller,false);
 if binding.owner_tenant_id=p_seller then
  begin perform app_private.require_pricing_cost_manager(p_seller);can_view_costs:=true;
  exception when insufficient_privilege then can_view_costs:=false;end;
 end if;
 select * into book from app_private.fulfillment_selling_price_books where id=binding.book_id;
 return jsonb_build_object('configured',true,'seller_tenant_id',p_seller,'book_id',book.id,'book_version',book.version,'currency',book.currency,
  'retail_rows',book.retail_rows,'wholesale_rows',book.wholesale_rows,'can_view_costs',can_view_costs,'cost_references',case when can_view_costs then book.cost_references else '[]'::jsonb end,
  'variants',coalesce((select jsonb_agg(jsonb_build_object('variant_id',link.variant_id,'pack_count',link.pack_count,'offer_kind',link.offer_kind,
   'retail',app_private.approved_selling_variant_price(p_seller,link.variant_id,'retail'),
   'tier_2',app_private.approved_selling_variant_price(p_seller,link.variant_id,'tier_2'),
   'tier_3',app_private.approved_selling_variant_price(p_seller,link.variant_id,'tier_3'),'top_tier',app_private.approved_selling_variant_price(p_seller,link.variant_id,'top_tier'),
   'actual_cost_ten_cents',case when not can_view_costs or link.retail_index is null then null else
    book.cost_references->link.retail_index->'actual_cost_ten_cents' end) order by link.variant_id)
   from app_private.fulfillment_selling_price_variants link where link.seller_tenant_id=p_seller and link.book_id=book.id),'[]'::jsonb),
  'reference_cost_is_sellable',false,'top_tier',case when app_private.company_quote_top_tier_source(p_seller)is null then null else (select jsonb_build_object('reference',jsonb_build_object('owner_tenant_id',n.owner_tenant_id,'plan_key','top-tier','version',n.version,'source_sha256',n.source_sha256),'rows',app_private.company_quote_top_tier_rows(n.owner_tenant_id,n.version))from app_private.fulfillment_named_price_sheets n where n.owner_tenant_id=app_private.company_quote_top_tier_source(p_seller)and n.plan_key='top-tier'order by n.version desc limit 1)end);
end$function$
;
CREATE OR REPLACE FUNCTION public.pos_quote_approved(p_client uuid, p_register uuid, p_location uuid, p_method text, p_country text, p_region text, p_lines jsonb, p_discount integer, p_customer jsonb, p_organization uuid, p_price_mode text, p_book uuid, p_book_version integer, p_expected_subtotal integer, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := app_private.require_fulfillment_actor();
  tenant public.tenants;
  organization public.bulk_buyer_accounts;
  entry jsonb;
  requested record;
  variant public.product_variants;
  batch public.batches;
  tier_price public.pos_organization_tier_prices;
  product_name text;
  line_quantity integer;
  selected_individual integer;
  selected_kit integer;
  priced_total integer;
  remaining_quantity integer;
  remaining_total integer;
  allocated_total integer;
  subtotal integer := 0;
  taxable integer; item_tax_input jsonb:='[]'::jsonb; item_tax_result jsonb;
  tax integer;
  total integer;
  quote public.pos_quotes;
  payload jsonb;
  replay jsonb;
  result jsonb;
  selection jsonb; binding app_private.fulfillment_selling_price_sellers;
  approved_book app_private.fulfillment_selling_price_books;
  new_quote_id uuid:=gen_random_uuid(); price_reviews jsonb:='[]'::jsonb; header_evidence jsonb;
  customer_name text := nullif(pg_catalog.btrim(p_customer ->> 'name'), '');
  customer_email text := nullif(pg_catalog.lower(pg_catalog.btrim(p_customer ->> 'email')), '');
  customer_phone text := nullif(pg_catalog.btrim(p_customer ->> 'phone'), '');
  address jsonb := coalesce(p_customer -> 'address', '{}'::jsonb);
begin
  perform app_private.require_selling_price_staff(p_client,true);
  select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_client and status='active' for share nowait;
  select * into approved_book from app_private.fulfillment_selling_price_books where id=binding.book_id;
  if p_price_mode is null or p_price_mode not in('retail','tier_2','tier_3') or p_discount is distinct from 0 or
    p_request is null or p_expected_subtotal is null or p_expected_subtotal not between 1 and 2000000000 then
    raise exception 'approved_selling_price_input_invalid' using errcode='22023';end if;
  if p_book is distinct from approved_book.id or p_book_version is distinct from approved_book.version then
    raise exception 'approved_pos_prices_changed' using errcode='40001';end if;
  if not app_private.can_operate_pos_register(actor, p_register)
    or not exists(
      select 1 from public.pos_registers register
      where register.id = p_register
        and register.client_tenant_id = p_client
        and register.location_id = p_location
        and register.status = 'active'
    )
    or p_method is null or p_method not in ('local_handover', 'shipment')
    or p_country is distinct from 'US'
    or p_region is null or p_region !~ '^[A-Z]{2}$'
    or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_array_length(p_lines) = 0
    or jsonb_array_length(p_lines) > 100
    or coalesce(p_discount, -1) < 0
    or jsonb_typeof(p_customer) is distinct from 'object'
    or customer_name is null
    or pg_catalog.length(customer_name) > 200
    or pg_catalog.length(coalesce(customer_phone, '')) > 50
    or (customer_email is not null and customer_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
  then
    raise exception 'pos_quote_invalid' using errcode = '22023';
  end if;
  if exists(
    select 1
    from jsonb_array_elements(p_lines) line
    group by line ->> 'variant_id', line ->> 'batch_id'
    having count(*) > 1
  ) then
    raise exception 'pos_quote_invalid' using errcode = '22023';
  end if;
  if p_method = 'shipment' and (
    customer_email is null
    or jsonb_typeof(address) <> 'object'
    or nullif(pg_catalog.btrim(address ->> 'line1'), '') is null
    or nullif(pg_catalog.btrim(address ->> 'city'), '') is null
    or pg_catalog.upper(pg_catalog.btrim(address ->> 'region')) <> p_region
    or nullif(pg_catalog.btrim(address ->> 'postal_code'), '') is null
    or pg_catalog.upper(coalesce(nullif(pg_catalog.btrim(address ->> 'country'), ''), 'US')) <> 'US'
  ) then
    raise exception 'pos_shipping_customer_required' using errcode = '22023';
  end if;

  select * into tenant from public.tenants where id = p_client and deleted_at is null;
  if tenant.id is null
    or not tenant.sales_tax_enabled
    or not exists(
      select 1 from public.pos_tax_coverages coverage
      where coverage.client_tenant_id = p_client
        and coverage.country_code = 'US'
        and coverage.region = p_region
        and coverage.status = 'active'
    )
  then
    raise exception 'pos_tax_coverage_required' using errcode = '23514';
  end if;
  if p_discount > 0
    and not app_private.has_fulfillment_client_capability(actor, p_client, 'client.pos.manage')
  then
    raise exception 'pos_discount_manager_required' using errcode = '42501';
  end if;

  if p_organization is not null then
    select * into organization from public.bulk_buyer_accounts account
      where account.id=p_organization and account.tenant_id=p_client and account.active for share nowait;
    if organization.id is null then raise exception 'pos_organization_tier_required' using errcode='23514';end if;
  end if;

  p_customer := jsonb_build_object(
    'name', customer_name,
    'email', customer_email,
    'phone', customer_phone,
    'organization', case when organization.id is null then null else jsonb_build_object(
      'id', organization.id,
      'name', organization.name,
      'pricing_tier', organization.pricing_tier,
      'commercial_version', organization.commercial_version
    ) end,
    'address', case when p_method = 'shipment' then jsonb_build_object(
      'name', coalesce(nullif(pg_catalog.btrim(address ->> 'name'), ''), customer_name),
      'line1', pg_catalog.btrim(address ->> 'line1'),
      'line2', nullif(pg_catalog.btrim(address ->> 'line2'), ''),
      'city', pg_catalog.btrim(address ->> 'city'),
      'region', p_region,
      'postal_code', pg_catalog.btrim(address ->> 'postal_code'),
      'country', 'US',
      'fulfillment_method', 'shipment'
    ) else jsonb_build_object(
      'name', customer_name,
      'fulfillment_method', 'local_handover'
    ) end
  );
  payload := jsonb_build_object(
    'client', p_client, 'register', p_register, 'location', p_location,
    'method', p_method, 'country', p_country, 'region', p_region,
    'lines', p_lines, 'discount', p_discount,
    'organization', p_organization, 'customer', p_customer,
    'price_mode',p_price_mode,'book_id',p_book,'book_version',p_book_version,'expected_subtotal',p_expected_subtotal
  );
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'approved_pos_quote', payload);
  if replay is not null then return replay; end if;
  if p_price_mode='tier_3'then raise exception 'retired_selling_price_plan'using errcode='22023';end if;

  for entry in select value from jsonb_array_elements(p_lines)
  loop
    if jsonb_typeof(entry) is distinct from 'object' or not(entry ?& array['variant_id','batch_id','quantity']) or
      entry-array['variant_id','batch_id','quantity']<>'{}'::jsonb or
      jsonb_typeof(entry->'variant_id') is distinct from 'string' or jsonb_typeof(entry->'batch_id') is distinct from 'string' or
      entry->>'variant_id'!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or
      entry->>'batch_id'!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or
      jsonb_typeof(entry -> 'quantity') is distinct from 'number'
      or (entry ->> 'quantity') !~ '^[0-9]+$'
    then
      raise exception 'pos_quote_invalid' using errcode = '22023';
    end if;
    line_quantity := (entry ->> 'quantity')::integer;
    select * into variant
    from public.product_variants
    where id = (entry ->> 'variant_id')::uuid
      and tenant_id = p_client
      and status = 'active'
      and currency = 'USD'
      and deleted_at is null;
    select * into batch
    from public.batches
    where id = (entry ->> 'batch_id')::uuid
      and tenant_id = p_client
      and variant_id = variant.id
      and status = 'available'
      and deleted_at is null
      and (expires_at is null or expires_at>now()) for share nowait;
    if variant.id is null
      or batch.id is null
      or not app_private.buyer_catalog_repack_lot_visible(batch.id)
      or not exists(select 1 from public.products p where p.id=variant.product_id and p.tenant_id=p_client and p.status='active' and p.deleted_at is null)
      or line_quantity <= 0
      or batch.quantity_available < line_quantity
      or not exists(
        select 1 from public.fulfillment_stock_balances balance
        where balance.stock_owner_tenant_id = p_client
          and balance.location_id = p_location
          and balance.batch_id = batch.id
          and balance.quantity_on_hand >= line_quantity
      )
    then
      raise exception 'pos_stock_unavailable' using errcode = '23514';
    end if;
  end loop;

  for requested in
    select (line.value ->> 'variant_id')::uuid as variant_id,
      sum((line.value ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_lines) line(value)
    group by (line.value ->> 'variant_id')::uuid
  loop
    select * into variant from public.product_variants where id = requested.variant_id;
    perform 1 from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_client and variant_id=variant.id for share nowait;
    selection:=app_private.approved_selling_variant_price(p_client,variant.id,p_price_mode);
    if selection is null then raise exception 'approved_selling_price_unavailable' using errcode='23514';end if;
    selected_individual:=(selection->>'unit_price_cents')::integer;
    if requested.quantity::bigint*selected_individual>2000000000 then raise exception 'pos_quote_invalid' using errcode='22023';end if;
    priced_total:=requested.quantity*selected_individual;
    if priced_total is null or subtotal::bigint + priced_total > 2000000000 then
      raise exception 'pos_quote_invalid' using errcode = '22023';
    end if;
    subtotal := subtotal + priced_total;
    price_reviews:=price_reviews||jsonb_build_array(jsonb_build_object('variant_id',variant.id,'quantity',requested.quantity,
      'unit_price_cents',selected_individual,'line_total_cents',priced_total,'link_version',(selection->>'link_version')::integer,
      'pack_count',(selection->>'pack_count')::integer,'offer_kind',selection->>'offer_kind'));
    item_tax_input:=item_tax_input||jsonb_build_array(jsonb_build_object('product_id',variant.product_id,'line_total_cents',priced_total));
  end loop;
  if subtotal<>p_expected_subtotal then raise exception 'approved_pos_prices_changed' using errcode='40001';end if;
  if p_discount > subtotal then raise exception 'pos_discount_invalid' using errcode = '22023'; end if;

  item_tax_result:=app_private.calculate_inventory_item_tax(p_client,p_region,item_tax_input,p_discount);
  taxable:=(item_tax_result->>'taxable_amount_cents')::integer;
  tax:=(item_tax_result->>'tax_cents')::integer;
  total:=(item_tax_result->>'total_cents')::integer;


  perform app_private.require_selling_price_staff(p_client,true);
  header_evidence:=jsonb_build_object('id',new_quote_id,'client_tenant_id',p_client,'location_id',p_location,
    'register_id',p_register,'actor_user_id',actor,'fulfillment_method',p_method,'country_code',p_country,'region',p_region,
    'currency','USD','subtotal_cents',subtotal,'discount_cents',0,'taxable_amount_cents',taxable,
    'tax_rate_millionths',(item_tax_result->>'tax_rate_millionths')::integer,'tax_cents',tax,'total_cents',total,
    'customer_snapshot',p_customer,'selling_price_mode',p_price_mode,'selling_price_book_id',p_book);
  insert into app_private.fulfillment_approved_pos_quotes(quote_id,seller_tenant_id,actor_user_id,request_id,book_id,price_mode,expected_quote,line_prices,request_payload)
    values(new_quote_id,p_client,actor,p_request,p_book,p_price_mode,header_evidence,price_reviews,payload);
  insert into public.pos_quotes(
    id,selling_price_mode,selling_price_book_id,client_tenant_id, location_id, register_id, actor_user_id,
    fulfillment_method, country_code, region, currency,
    subtotal_cents, discount_cents, taxable_amount_cents,
    tax_rate_millionths, tax_cents, total_cents, customer_snapshot,
    organization_account_id, organization_pricing_tier,
    organization_commercial_version, expires_at, request_id
  ) values (
    new_quote_id,p_price_mode,p_book,p_client, p_location, p_register, actor,
    p_method, p_country, p_region, 'USD', subtotal, p_discount, taxable,
    (item_tax_result->>'tax_rate_millionths')::integer, tax, total, p_customer,
    organization.id, organization.pricing_tier, organization.commercial_version,
    now() + interval '30 minutes', p_request
  ) returning * into quote;
  insert into app_private.fulfillment_pos_item_tax_snapshots(quote_id,client_tenant_id,calculation)values(quote.id,p_client,item_tax_result);

  for requested in
    select (line.value ->> 'variant_id')::uuid as variant_id,
      sum((line.value ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_lines) line(value)
    group by (line.value ->> 'variant_id')::uuid
  loop
    select * into variant from public.product_variants where id = requested.variant_id;
    perform 1 from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_client and variant_id=variant.id for share nowait;
    selection:=app_private.approved_selling_variant_price(p_client,variant.id,p_price_mode);
    if selection is null then raise exception 'approved_selling_price_unavailable' using errcode='23514';end if;
    selected_individual:=(selection->>'unit_price_cents')::integer;
    if requested.quantity::bigint*selected_individual>2000000000 then raise exception 'pos_quote_invalid' using errcode='22023';end if;
    priced_total:=requested.quantity*selected_individual;
    remaining_quantity := requested.quantity;
    remaining_total := priced_total;
    select concat_ws(' · ',name,variant.name,case when selection->>'offer_kind'='with_materials' then 'with materials' end) into product_name from public.products where id = variant.product_id;
    for entry in
      select line.value
      from jsonb_array_elements(p_lines) line(value)
      where (line.value ->> 'variant_id')::uuid = requested.variant_id
      order by line.value ->> 'batch_id'
    loop
      line_quantity := (entry ->> 'quantity')::integer;
      allocated_total := case
        when line_quantity = remaining_quantity then remaining_total
        else (remaining_total::bigint * line_quantity / remaining_quantity)::integer
      end;
      insert into public.pos_quote_lines(
        quote_id, variant_id, batch_id, product_name, sku,
        quantity, unit_price_cents, line_total_cents
      ) values (
        quote.id, variant.id, (entry ->> 'batch_id')::uuid,
        product_name, variant.sku, line_quantity,
        selected_individual, allocated_total
      );
      remaining_quantity := remaining_quantity - line_quantity;
      remaining_total := remaining_total - allocated_total;
    end loop;
  end loop;

  result := jsonb_build_object(
    'quote_id', quote.id,'request_input',payload,'price_mode',p_price_mode,'book_id',p_book,'book_version',p_book_version,'actor_user_id',actor,'request_id',p_request,'seller_tenant_id',p_client,
    'version', quote.version,
    'expires_at', quote.expires_at,
    'currency', 'USD',
    'organization_account_id', organization.id,
    'organization_pricing_tier', organization.pricing_tier,
    'subtotal_cents', subtotal,
    'discount_cents', p_discount,
    'tax_cents', tax,
    'total_cents', total
  );
  return app_private.finish_fulfillment_access_request(
    actor, p_request, 'approved_pos_quote', payload, result
  );
exception when lock_not_available then raise exception 'approved_pos_prices_changed' using errcode='40001';
end
$function$
;
CREATE OR REPLACE FUNCTION public.pos_quote_with_shipping(p_client uuid, p_register uuid, p_location uuid, p_method text, p_country text, p_region text, p_lines jsonb, p_discount integer, p_shipping integer, p_customer jsonb, p_organization uuid, p_price_mode text, p_book uuid, p_book_version integer, p_expected_subtotal integer, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := app_private.require_fulfillment_actor();
  tenant public.tenants;
  organization public.bulk_buyer_accounts;
  entry jsonb;
  requested record;
  variant public.product_variants;
  batch public.batches;
  tier_price public.pos_organization_tier_prices;
  product_name text;
  line_quantity integer;
  selected_individual integer;
  selected_kit integer;
  priced_total integer;
  remaining_quantity integer;
  remaining_total integer;
  allocated_total integer;
  subtotal integer := 0;
  taxable integer; item_tax_input jsonb:='[]'::jsonb; item_tax_result jsonb;
  tax integer;
  total integer;
  quote public.pos_quotes;
  payload jsonb;
  replay jsonb;
  result jsonb;
  selection jsonb; binding app_private.fulfillment_selling_price_sellers;
  approved_book app_private.fulfillment_selling_price_books;
  new_quote_id uuid:=gen_random_uuid(); price_reviews jsonb:='[]'::jsonb; header_evidence jsonb;
  customer_name text := nullif(pg_catalog.btrim(p_customer ->> 'name'), '');
  customer_email text := nullif(pg_catalog.lower(pg_catalog.btrim(p_customer ->> 'email')), '');
  customer_phone text := nullif(pg_catalog.btrim(p_customer ->> 'phone'), '');
  address jsonb := coalesce(p_customer -> 'address', '{}'::jsonb);
begin
  if p_shipping is null or p_shipping not between 0 and 100000000 or(p_method='local_handover' and p_shipping<>0)then raise exception 'pos_shipping_invalid' using errcode='22023';end if;
  perform app_private.require_selling_price_staff(p_client,true);
  select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_client and status='active' for share nowait;
  select * into approved_book from app_private.fulfillment_selling_price_books where id=binding.book_id;
  if p_price_mode is null or p_price_mode not in('retail','tier_2','tier_3') or p_discount is distinct from 0 or
    p_request is null or p_expected_subtotal is null or p_expected_subtotal not between 1 and 2000000000 then
    raise exception 'approved_selling_price_input_invalid' using errcode='22023';end if;
  if p_book is distinct from approved_book.id or p_book_version is distinct from approved_book.version then
    raise exception 'approved_pos_prices_changed' using errcode='40001';end if;
  if not app_private.can_operate_pos_register(actor, p_register)
    or not exists(
      select 1 from public.pos_registers register
      where register.id = p_register
        and register.client_tenant_id = p_client
        and register.location_id = p_location
        and register.status = 'active'
    )
    or p_method is null or p_method not in ('local_handover', 'shipment')
    or p_country is distinct from 'US'
    or p_region is null or p_region !~ '^[A-Z]{2}$'
    or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_array_length(p_lines) = 0
    or jsonb_array_length(p_lines) > 100
    or coalesce(p_discount, -1) < 0
    or jsonb_typeof(p_customer) is distinct from 'object'
    or customer_name is null
    or pg_catalog.length(customer_name) > 200
    or pg_catalog.length(coalesce(customer_phone, '')) > 50
    or (customer_email is not null and customer_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
  then
    raise exception 'pos_quote_invalid' using errcode = '22023';
  end if;
  if exists(
    select 1
    from jsonb_array_elements(p_lines) line
    group by line ->> 'variant_id', line ->> 'batch_id'
    having count(*) > 1
  ) then
    raise exception 'pos_quote_invalid' using errcode = '22023';
  end if;
  if p_method = 'shipment' and (
    customer_email is null
    or jsonb_typeof(address) <> 'object'
    or nullif(pg_catalog.btrim(address ->> 'line1'), '') is null
    or nullif(pg_catalog.btrim(address ->> 'city'), '') is null
    or pg_catalog.upper(pg_catalog.btrim(address ->> 'region')) <> p_region
    or nullif(pg_catalog.btrim(address ->> 'postal_code'), '') is null
    or pg_catalog.upper(coalesce(nullif(pg_catalog.btrim(address ->> 'country'), ''), 'US')) <> 'US'
  ) then
    raise exception 'pos_shipping_customer_required' using errcode = '22023';
  end if;

  select * into tenant from public.tenants where id = p_client and deleted_at is null;
  if tenant.id is null
    or not tenant.sales_tax_enabled
    or not exists(
      select 1 from public.pos_tax_coverages coverage
      where coverage.client_tenant_id = p_client
        and coverage.country_code = 'US'
        and coverage.region = p_region
        and coverage.status = 'active'
    )
  then
    raise exception 'pos_tax_coverage_required' using errcode = '23514';
  end if;
  if p_discount > 0
    and not app_private.has_fulfillment_client_capability(actor, p_client, 'client.pos.manage')
  then
    raise exception 'pos_discount_manager_required' using errcode = '42501';
  end if;

  if p_organization is not null then
    select * into organization from public.bulk_buyer_accounts account
      where account.id=p_organization and account.tenant_id=p_client and account.active for share nowait;
    if organization.id is null then raise exception 'pos_organization_tier_required' using errcode='23514';end if;
  end if;

  p_customer := jsonb_build_object(
    'name', customer_name,
    'email', customer_email,
    'phone', customer_phone,
    'organization', case when organization.id is null then null else jsonb_build_object(
      'id', organization.id,
      'name', organization.name,
      'pricing_tier', organization.pricing_tier,
      'commercial_version', organization.commercial_version
    ) end,
    'address', case when p_method = 'shipment' then jsonb_build_object(
      'name', coalesce(nullif(pg_catalog.btrim(address ->> 'name'), ''), customer_name),
      'line1', pg_catalog.btrim(address ->> 'line1'),
      'line2', nullif(pg_catalog.btrim(address ->> 'line2'), ''),
      'city', pg_catalog.btrim(address ->> 'city'),
      'region', p_region,
      'postal_code', pg_catalog.btrim(address ->> 'postal_code'),
      'country', 'US',
      'fulfillment_method', 'shipment'
    ) else jsonb_build_object(
      'name', customer_name,
      'fulfillment_method', 'local_handover'
    ) end
  );
  payload := jsonb_build_object(
    'client', p_client, 'register', p_register, 'location', p_location,
    'method', p_method, 'country', p_country, 'region', p_region,
    'lines', p_lines, 'discount', p_discount,
    'organization', p_organization, 'customer', p_customer,
    'price_mode',p_price_mode,'book_id',p_book,'book_version',p_book_version,'expected_subtotal',p_expected_subtotal,'shipping_cents',p_shipping
  );
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'approved_pos_quote', payload);
  if replay is not null then return replay; end if;
  if p_price_mode='tier_3'then raise exception 'retired_selling_price_plan'using errcode='22023';end if;

  for entry in select value from jsonb_array_elements(p_lines)
  loop
    if jsonb_typeof(entry) is distinct from 'object' or not(entry ?& array['variant_id','batch_id','quantity']) or
      entry-array['variant_id','batch_id','quantity']<>'{}'::jsonb or
      jsonb_typeof(entry->'variant_id') is distinct from 'string' or jsonb_typeof(entry->'batch_id') is distinct from 'string' or
      entry->>'variant_id'!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or
      entry->>'batch_id'!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or
      jsonb_typeof(entry -> 'quantity') is distinct from 'number'
      or (entry ->> 'quantity') !~ '^[0-9]+$'
    then
      raise exception 'pos_quote_invalid' using errcode = '22023';
    end if;
    line_quantity := (entry ->> 'quantity')::integer;
    select * into variant
    from public.product_variants
    where id = (entry ->> 'variant_id')::uuid
      and tenant_id = p_client
      and status = 'active'
      and currency = 'USD'
      and deleted_at is null;
    select * into batch
    from public.batches
    where id = (entry ->> 'batch_id')::uuid
      and tenant_id = p_client
      and variant_id = variant.id
      and status = 'available'
      and deleted_at is null
      and (expires_at is null or expires_at>now()) for share nowait;
    if variant.id is null
      or batch.id is null
      or not app_private.buyer_catalog_repack_lot_visible(batch.id)
      or not exists(select 1 from public.products p where p.id=variant.product_id and p.tenant_id=p_client and p.status='active' and p.deleted_at is null)
      or line_quantity <= 0
      or batch.quantity_available < line_quantity
      or not exists(
        select 1 from public.fulfillment_stock_balances balance
        where balance.stock_owner_tenant_id = p_client
          and balance.location_id = p_location
          and balance.batch_id = batch.id
          and balance.quantity_on_hand >= line_quantity
      )
    then
      raise exception 'pos_stock_unavailable' using errcode = '23514';
    end if;
  end loop;

  for requested in
    select (line.value ->> 'variant_id')::uuid as variant_id,
      sum((line.value ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_lines) line(value)
    group by (line.value ->> 'variant_id')::uuid
  loop
    select * into variant from public.product_variants where id = requested.variant_id;
    perform 1 from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_client and variant_id=variant.id for share nowait;
    selection:=app_private.approved_selling_variant_price(p_client,variant.id,p_price_mode);
    if selection is null then raise exception 'approved_selling_price_unavailable' using errcode='23514';end if;
    selected_individual:=(selection->>'unit_price_cents')::integer;
    if requested.quantity::bigint*selected_individual>2000000000 then raise exception 'pos_quote_invalid' using errcode='22023';end if;
    priced_total:=requested.quantity*selected_individual;
    if priced_total is null or subtotal::bigint + priced_total > 2000000000 then
      raise exception 'pos_quote_invalid' using errcode = '22023';
    end if;
    subtotal := subtotal + priced_total;
    price_reviews:=price_reviews||jsonb_build_array(jsonb_build_object('variant_id',variant.id,'quantity',requested.quantity,
      'unit_price_cents',selected_individual,'line_total_cents',priced_total,'link_version',(selection->>'link_version')::integer,
      'pack_count',(selection->>'pack_count')::integer,'offer_kind',selection->>'offer_kind'));
    item_tax_input:=item_tax_input||jsonb_build_array(jsonb_build_object('product_id',variant.product_id,'line_total_cents',priced_total));
  end loop;
  if subtotal<>p_expected_subtotal then raise exception 'approved_pos_prices_changed' using errcode='40001';end if;
  if p_discount > subtotal then raise exception 'pos_discount_invalid' using errcode = '22023'; end if;

  item_tax_result:=app_private.calculate_inventory_item_tax(p_client,p_region,item_tax_input,p_discount);
  item_tax_result:=app_private.apply_pos_shipping_tax(p_client,p_region,p_shipping,item_tax_result);
  taxable:=(item_tax_result->>'taxable_amount_cents')::integer;
  tax:=(item_tax_result->>'tax_cents')::integer;
  total:=(item_tax_result->>'total_cents')::integer;


  perform app_private.require_selling_price_staff(p_client,true);
  header_evidence:=jsonb_build_object('id',new_quote_id,'client_tenant_id',p_client,'location_id',p_location,
    'register_id',p_register,'actor_user_id',actor,'fulfillment_method',p_method,'country_code',p_country,'region',p_region,
    'currency','USD','shipping_cents',p_shipping,'subtotal_cents',subtotal,'discount_cents',0,'taxable_amount_cents',taxable,
    'tax_rate_millionths',(item_tax_result->>'tax_rate_millionths')::integer,'tax_cents',tax,'total_cents',total,
    'customer_snapshot',p_customer,'selling_price_mode',p_price_mode,'selling_price_book_id',p_book);
  insert into app_private.fulfillment_approved_pos_quotes(quote_id,seller_tenant_id,actor_user_id,request_id,book_id,price_mode,expected_quote,line_prices,request_payload)
    values(new_quote_id,p_client,actor,p_request,p_book,p_price_mode,header_evidence,price_reviews,payload);
  insert into public.pos_quotes(
    id,shipping_cents,selling_price_mode,selling_price_book_id,client_tenant_id, location_id, register_id, actor_user_id,
    fulfillment_method, country_code, region, currency,
    subtotal_cents, discount_cents, taxable_amount_cents,
    tax_rate_millionths, tax_cents, total_cents, customer_snapshot,
    organization_account_id, organization_pricing_tier,
    organization_commercial_version, expires_at, request_id
  ) values (
    new_quote_id,p_shipping,p_price_mode,p_book,p_client, p_location, p_register, actor,
    p_method, p_country, p_region, 'USD', subtotal, p_discount, taxable,
    (item_tax_result->>'tax_rate_millionths')::integer, tax, total, p_customer,
    organization.id, organization.pricing_tier, organization.commercial_version,
    now() + interval '30 minutes', p_request
  ) returning * into quote;
  insert into app_private.fulfillment_pos_item_tax_snapshots(quote_id,client_tenant_id,calculation)values(quote.id,p_client,item_tax_result);

  for requested in
    select (line.value ->> 'variant_id')::uuid as variant_id,
      sum((line.value ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_lines) line(value)
    group by (line.value ->> 'variant_id')::uuid
  loop
    select * into variant from public.product_variants where id = requested.variant_id;
    perform 1 from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_client and variant_id=variant.id for share nowait;
    selection:=app_private.approved_selling_variant_price(p_client,variant.id,p_price_mode);
    if selection is null then raise exception 'approved_selling_price_unavailable' using errcode='23514';end if;
    selected_individual:=(selection->>'unit_price_cents')::integer;
    if requested.quantity::bigint*selected_individual>2000000000 then raise exception 'pos_quote_invalid' using errcode='22023';end if;
    priced_total:=requested.quantity*selected_individual;
    remaining_quantity := requested.quantity;
    remaining_total := priced_total;
    select concat_ws(' · ',name,variant.name,case when selection->>'offer_kind'='with_materials' then 'with materials' end) into product_name from public.products where id = variant.product_id;
    for entry in
      select line.value
      from jsonb_array_elements(p_lines) line(value)
      where (line.value ->> 'variant_id')::uuid = requested.variant_id
      order by line.value ->> 'batch_id'
    loop
      line_quantity := (entry ->> 'quantity')::integer;
      allocated_total := case
        when line_quantity = remaining_quantity then remaining_total
        else (remaining_total::bigint * line_quantity / remaining_quantity)::integer
      end;
      insert into public.pos_quote_lines(
        quote_id, variant_id, batch_id, product_name, sku,
        quantity, unit_price_cents, line_total_cents
      ) values (
        quote.id, variant.id, (entry ->> 'batch_id')::uuid,
        product_name, variant.sku, line_quantity,
        selected_individual, allocated_total
      );
      remaining_quantity := remaining_quantity - line_quantity;
      remaining_total := remaining_total - allocated_total;
    end loop;
  end loop;

  result := jsonb_build_object(
    'quote_id', quote.id,'request_input',payload,'price_mode',p_price_mode,'book_id',p_book,'book_version',p_book_version,'actor_user_id',actor,'request_id',p_request,'seller_tenant_id',p_client,
    'version', quote.version,
    'expires_at', quote.expires_at,
    'currency', 'USD',
    'organization_account_id', organization.id,
    'organization_pricing_tier', organization.pricing_tier,
    'shipping_cents',p_shipping,'subtotal_cents', subtotal,
    'discount_cents', p_discount,
    'tax_cents', tax,
    'total_cents', total
  );
  return app_private.finish_fulfillment_access_request(
    actor, p_request, 'approved_pos_quote', payload, result
  );
exception when lock_not_available then raise exception 'approved_pos_prices_changed' using errcode='40001';
end
$function$
;
CREATE OR REPLACE FUNCTION public.pos_quote_with_named_sheet(p_client uuid, p_register uuid, p_location uuid, p_method text, p_country text, p_region text, p_lines jsonb, p_discount integer, p_shipping integer, p_customer jsonb, p_organization uuid, p_price_mode text, p_book uuid, p_book_version integer, p_expected_subtotal integer, p_request uuid, p_named_sheet jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := app_private.require_fulfillment_actor();
  tenant public.tenants;
  organization public.bulk_buyer_accounts;
  entry jsonb;
  requested record;
  variant public.product_variants;
  batch public.batches;
  tier_price public.pos_organization_tier_prices;
  product_name text;
  line_quantity integer;
  selected_individual integer;
  selected_kit integer;
  priced_total integer;
  remaining_quantity integer;
  remaining_total integer;
  allocated_total integer;
  subtotal integer := 0;
  taxable integer; item_tax_input jsonb:='[]'::jsonb; item_tax_result jsonb;
  tax integer;
  total integer;
  quote public.pos_quotes;
  payload jsonb;
  replay jsonb;
  result jsonb;
  selection jsonb; binding app_private.fulfillment_selling_price_sellers;
  approved_book app_private.fulfillment_selling_price_books;
  new_quote_id uuid:=gen_random_uuid(); price_reviews jsonb:='[]'::jsonb; header_evidence jsonb;
  customer_name text := nullif(pg_catalog.btrim(p_customer ->> 'name'), '');
  customer_email text := nullif(pg_catalog.lower(pg_catalog.btrim(p_customer ->> 'email')), '');
  customer_phone text := nullif(pg_catalog.btrim(p_customer ->> 'phone'), '');
  address jsonb := coalesce(p_customer -> 'address', '{}'::jsonb);
begin
  if p_shipping is null or p_shipping not between 0 and 100000000 or(p_method='local_handover' and p_shipping<>0)then raise exception 'pos_shipping_invalid' using errcode='22023';end if;
  perform app_private.require_selling_price_staff(p_client,true);
  select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_client and status='active' for share nowait;
  select * into approved_book from app_private.fulfillment_selling_price_books where id=binding.book_id;
  if p_price_mode is null or p_price_mode not in('retail','tier_2','top_tier') or p_discount is distinct from 0 or
    p_request is null or p_expected_subtotal is null or p_expected_subtotal not between 1 and 2000000000 then
    raise exception 'approved_selling_price_input_invalid' using errcode='22023';end if;
  if p_book is distinct from approved_book.id or p_book_version is distinct from approved_book.version then
    raise exception 'approved_pos_prices_changed' using errcode='40001';end if;
  if not app_private.can_operate_pos_register(actor, p_register)
    or not exists(
      select 1 from public.pos_registers register
      where register.id = p_register
        and register.client_tenant_id = p_client
        and register.location_id = p_location
        and register.status = 'active'
    )
    or p_method is null or p_method not in ('local_handover', 'shipment')
    or p_country is distinct from 'US'
    or p_region is null or p_region !~ '^[A-Z]{2}$'
    or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_array_length(p_lines) = 0
    or jsonb_array_length(p_lines) > 100
    or coalesce(p_discount, -1) < 0
    or jsonb_typeof(p_customer) is distinct from 'object'
    or customer_name is null
    or pg_catalog.length(customer_name) > 200
    or pg_catalog.length(coalesce(customer_phone, '')) > 50
    or (customer_email is not null and customer_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
  then
    raise exception 'pos_quote_invalid' using errcode = '22023';
  end if;
  if exists(
    select 1
    from jsonb_array_elements(p_lines) line
    group by line ->> 'variant_id', line ->> 'batch_id'
    having count(*) > 1
  ) then
    raise exception 'pos_quote_invalid' using errcode = '22023';
  end if;
  if p_method = 'shipment' and (
    customer_email is null
    or jsonb_typeof(address) <> 'object'
    or nullif(pg_catalog.btrim(address ->> 'line1'), '') is null
    or nullif(pg_catalog.btrim(address ->> 'city'), '') is null
    or pg_catalog.upper(pg_catalog.btrim(address ->> 'region')) <> p_region
    or nullif(pg_catalog.btrim(address ->> 'postal_code'), '') is null
    or pg_catalog.upper(coalesce(nullif(pg_catalog.btrim(address ->> 'country'), ''), 'US')) <> 'US'
  ) then
    raise exception 'pos_shipping_customer_required' using errcode = '22023';
  end if;

  select * into tenant from public.tenants where id = p_client and deleted_at is null;
  if tenant.id is null
    or not tenant.sales_tax_enabled
    or not exists(
      select 1 from public.pos_tax_coverages coverage
      where coverage.client_tenant_id = p_client
        and coverage.country_code = 'US'
        and coverage.region = p_region
        and coverage.status = 'active'
    )
  then
    raise exception 'pos_tax_coverage_required' using errcode = '23514';
  end if;
  if p_discount > 0
    and not app_private.has_fulfillment_client_capability(actor, p_client, 'client.pos.manage')
  then
    raise exception 'pos_discount_manager_required' using errcode = '42501';
  end if;

  if p_organization is not null then
    select * into organization from public.bulk_buyer_accounts account
      where account.id=p_organization and account.tenant_id=p_client and account.active for share nowait;
    if organization.id is null then raise exception 'pos_organization_tier_required' using errcode='23514';end if;
  end if;

  p_customer := jsonb_build_object(
    'name', customer_name,
    'email', customer_email,
    'phone', customer_phone,
    'organization', case when organization.id is null then null else jsonb_build_object(
      'id', organization.id,
      'name', organization.name,
      'pricing_tier', organization.pricing_tier,
      'commercial_version', organization.commercial_version
    ) end,
    'address', case when p_method = 'shipment' then jsonb_build_object(
      'name', coalesce(nullif(pg_catalog.btrim(address ->> 'name'), ''), customer_name),
      'line1', pg_catalog.btrim(address ->> 'line1'),
      'line2', nullif(pg_catalog.btrim(address ->> 'line2'), ''),
      'city', pg_catalog.btrim(address ->> 'city'),
      'region', p_region,
      'postal_code', pg_catalog.btrim(address ->> 'postal_code'),
      'country', 'US',
      'fulfillment_method', 'shipment'
    ) else jsonb_build_object(
      'name', customer_name,
      'fulfillment_method', 'local_handover'
    ) end
  );
  payload := jsonb_build_object(
    'client', p_client, 'register', p_register, 'location', p_location,
    'method', p_method, 'country', p_country, 'region', p_region,
    'lines', p_lines, 'discount', p_discount,
    'organization', p_organization, 'customer', p_customer,
    'price_mode',p_price_mode,'book_id',p_book,'book_version',p_book_version,'expected_subtotal',p_expected_subtotal,'shipping_cents',p_shipping
  );
  if p_price_mode='top_tier'then payload:=payload||jsonb_build_object('named_sheet',p_named_sheet);end if;
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'approved_pos_quote', payload);
  if replay is not null then return replay; end if;
  if p_price_mode='top_tier' then
    if not pg_try_advisory_xact_lock_shared(hashtextextended('named-price-sheet:'||app_private.company_quote_top_tier_source(p_client)::text||':top-tier',0))then raise exception 'top_tier_pos_prices_changed'using errcode='40001';end if;
    perform 1 from app_private.fulfillment_provider_price_sources s join public.fulfillment_provider_accounts p on p.id=s.provider_id where p.operator_tenant_id=p_client for share of s,p nowait;
    perform 1 from app_private.fulfillment_selling_price_sellers s where s.seller_tenant_id=app_private.company_quote_top_tier_source(p_client)for share nowait;
    perform 1 from app_private.fulfillment_named_price_sheets n where n.owner_tenant_id=app_private.company_quote_top_tier_source(p_client)and n.plan_key='top-tier'order by n.version for share nowait;
    if p_named_sheet is distinct from (select jsonb_build_object('owner_tenant_id',n.owner_tenant_id,'plan_key','top-tier','version',n.version,'source_sha256',n.source_sha256)from app_private.fulfillment_named_price_sheets n where n.owner_tenant_id=app_private.company_quote_top_tier_source(p_client)and n.plan_key='top-tier'order by n.version desc limit 1) or p_named_sheet is null then raise exception 'top_tier_pos_prices_changed' using errcode='40001';end if;
  elsif p_named_sheet is not null then raise exception 'top_tier_pos_reference_invalid'using errcode='22023';end if;


  for entry in select value from jsonb_array_elements(p_lines)
  loop
    if jsonb_typeof(entry) is distinct from 'object' or not(entry ?& array['variant_id','batch_id','quantity']) or
      entry-array['variant_id','batch_id','quantity']<>'{}'::jsonb or
      jsonb_typeof(entry->'variant_id') is distinct from 'string' or jsonb_typeof(entry->'batch_id') is distinct from 'string' or
      entry->>'variant_id'!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or
      entry->>'batch_id'!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or
      jsonb_typeof(entry -> 'quantity') is distinct from 'number'
      or (entry ->> 'quantity') !~ '^[0-9]+$'
    then
      raise exception 'pos_quote_invalid' using errcode = '22023';
    end if;
    line_quantity := (entry ->> 'quantity')::integer;
    select * into variant
    from public.product_variants
    where id = (entry ->> 'variant_id')::uuid
      and tenant_id = p_client
      and status = 'active'
      and currency = 'USD'
      and deleted_at is null;
    select * into batch
    from public.batches
    where id = (entry ->> 'batch_id')::uuid
      and tenant_id = p_client
      and variant_id = variant.id
      and status = 'available'
      and deleted_at is null
      and (expires_at is null or expires_at>now()) for share nowait;
    if variant.id is null
      or batch.id is null
      or not app_private.buyer_catalog_repack_lot_visible(batch.id)
      or not exists(select 1 from public.products p where p.id=variant.product_id and p.tenant_id=p_client and p.status='active' and p.deleted_at is null)
      or line_quantity <= 0
      or batch.quantity_available < line_quantity
      or not exists(
        select 1 from public.fulfillment_stock_balances balance
        where balance.stock_owner_tenant_id = p_client
          and balance.location_id = p_location
          and balance.batch_id = batch.id
          and balance.quantity_on_hand >= line_quantity
      )
    then
      raise exception 'pos_stock_unavailable' using errcode = '23514';
    end if;
  end loop;

  for requested in
    select (line.value ->> 'variant_id')::uuid as variant_id,
      sum((line.value ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_lines) line(value)
    group by (line.value ->> 'variant_id')::uuid
  loop
    select * into variant from public.product_variants where id = requested.variant_id;
    perform 1 from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_client and variant_id=variant.id for share nowait;
    selection:=app_private.approved_selling_variant_price(p_client,variant.id,p_price_mode);
    if selection is null then raise exception 'approved_selling_price_unavailable' using errcode='23514';end if;
    selected_individual:=(selection->>'unit_price_cents')::integer;
    if requested.quantity::bigint*selected_individual>2000000000 then raise exception 'pos_quote_invalid' using errcode='22023';end if;
    priced_total:=requested.quantity*selected_individual;
    if priced_total is null or subtotal::bigint + priced_total > 2000000000 then
      raise exception 'pos_quote_invalid' using errcode = '22023';
    end if;
    subtotal := subtotal + priced_total;
    price_reviews:=price_reviews||jsonb_build_array(jsonb_build_object('variant_id',variant.id,'quantity',requested.quantity,
      'unit_price_cents',selected_individual,'line_total_cents',priced_total,'link_version',(selection->>'link_version')::integer,
      'pack_count',(selection->>'pack_count')::integer,'offer_kind',selection->>'offer_kind')||(case when p_price_mode='top_tier'then jsonb_build_object('named_sheet',selection->'named_sheet','named_source_index',selection->'named_source_index')else '{}'::jsonb end));
    item_tax_input:=item_tax_input||jsonb_build_array(jsonb_build_object('product_id',variant.product_id,'line_total_cents',priced_total));
  end loop;
  if subtotal<>p_expected_subtotal then raise exception 'approved_pos_prices_changed' using errcode='40001';end if;
  if p_discount > subtotal then raise exception 'pos_discount_invalid' using errcode = '22023'; end if;

  item_tax_result:=app_private.calculate_inventory_item_tax(p_client,p_region,item_tax_input,p_discount);
  item_tax_result:=app_private.apply_pos_shipping_tax(p_client,p_region,p_shipping,item_tax_result);
  taxable:=(item_tax_result->>'taxable_amount_cents')::integer;
  tax:=(item_tax_result->>'tax_cents')::integer;
  total:=(item_tax_result->>'total_cents')::integer;


  perform app_private.require_selling_price_staff(p_client,true);
  header_evidence:=jsonb_build_object('id',new_quote_id,'client_tenant_id',p_client,'location_id',p_location,
    'register_id',p_register,'actor_user_id',actor,'fulfillment_method',p_method,'country_code',p_country,'region',p_region,
    'currency','USD','shipping_cents',p_shipping,'subtotal_cents',subtotal,'discount_cents',0,'taxable_amount_cents',taxable,
    'tax_rate_millionths',(item_tax_result->>'tax_rate_millionths')::integer,'tax_cents',tax,'total_cents',total,
    'customer_snapshot',p_customer,'selling_price_mode',p_price_mode,'selling_price_book_id',p_book);
  insert into app_private.fulfillment_approved_pos_quotes(quote_id,seller_tenant_id,actor_user_id,request_id,book_id,price_mode,expected_quote,line_prices,request_payload)
    values(new_quote_id,p_client,actor,p_request,p_book,p_price_mode,header_evidence,price_reviews,payload);
  insert into public.pos_quotes(
    id,shipping_cents,selling_price_mode,selling_price_book_id,client_tenant_id, location_id, register_id, actor_user_id,
    fulfillment_method, country_code, region, currency,
    subtotal_cents, discount_cents, taxable_amount_cents,
    tax_rate_millionths, tax_cents, total_cents, customer_snapshot,
    organization_account_id, organization_pricing_tier,
    organization_commercial_version, expires_at, request_id
  ) values (
    new_quote_id,p_shipping,p_price_mode,p_book,p_client, p_location, p_register, actor,
    p_method, p_country, p_region, 'USD', subtotal, p_discount, taxable,
    (item_tax_result->>'tax_rate_millionths')::integer, tax, total, p_customer,
    organization.id, organization.pricing_tier, organization.commercial_version,
    now() + interval '30 minutes', p_request
  ) returning * into quote;
  insert into app_private.fulfillment_pos_item_tax_snapshots(quote_id,client_tenant_id,calculation)values(quote.id,p_client,item_tax_result);

  for requested in
    select (line.value ->> 'variant_id')::uuid as variant_id,
      sum((line.value ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_lines) line(value)
    group by (line.value ->> 'variant_id')::uuid
  loop
    select * into variant from public.product_variants where id = requested.variant_id;
    perform 1 from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_client and variant_id=variant.id for share nowait;
    selection:=app_private.approved_selling_variant_price(p_client,variant.id,p_price_mode);
    if selection is null then raise exception 'approved_selling_price_unavailable' using errcode='23514';end if;
    selected_individual:=(selection->>'unit_price_cents')::integer;
    if requested.quantity::bigint*selected_individual>2000000000 then raise exception 'pos_quote_invalid' using errcode='22023';end if;
    priced_total:=requested.quantity*selected_individual;
    remaining_quantity := requested.quantity;
    remaining_total := priced_total;
    select concat_ws(' · ',name,variant.name,case when selection->>'offer_kind'='with_materials' then 'with materials' end) into product_name from public.products where id = variant.product_id;
    for entry in
      select line.value
      from jsonb_array_elements(p_lines) line(value)
      where (line.value ->> 'variant_id')::uuid = requested.variant_id
      order by line.value ->> 'batch_id'
    loop
      line_quantity := (entry ->> 'quantity')::integer;
      allocated_total := case
        when line_quantity = remaining_quantity then remaining_total
        else (remaining_total::bigint * line_quantity / remaining_quantity)::integer
      end;
      insert into public.pos_quote_lines(
        quote_id, variant_id, batch_id, product_name, sku,
        quantity, unit_price_cents, line_total_cents
      ) values (
        quote.id, variant.id, (entry ->> 'batch_id')::uuid,
        product_name, variant.sku, line_quantity,
        selected_individual, allocated_total
      );
      remaining_quantity := remaining_quantity - line_quantity;
      remaining_total := remaining_total - allocated_total;
    end loop;
  end loop;

  result := jsonb_build_object(
    'quote_id', quote.id,'request_input',payload,'price_mode',p_price_mode,'book_id',p_book,'book_version',p_book_version,'actor_user_id',actor,'request_id',p_request,'seller_tenant_id',p_client,
    'version', quote.version,
    'expires_at', quote.expires_at,
    'currency', 'USD',
    'organization_account_id', organization.id,
    'organization_pricing_tier', organization.pricing_tier,
    'shipping_cents',p_shipping,'subtotal_cents', subtotal,
    'discount_cents', p_discount,
    'tax_cents', tax,
    'total_cents', total
  );
  if p_price_mode='top_tier'then result:=result||jsonb_build_object('named_sheet',p_named_sheet);end if;
  return app_private.finish_fulfillment_access_request(
    actor, p_request, 'approved_pos_quote', payload, result
  );
exception when lock_not_available then raise exception 'approved_pos_prices_changed' using errcode='40001';
end
$function$
;
revoke all on function public.pos_quote_with_named_sheet(uuid,uuid,uuid,text,text,text,jsonb,integer,integer,jsonb,uuid,text,uuid,integer,integer,uuid,jsonb)from public,anon,service_role;grant execute on function public.pos_quote_with_named_sheet(uuid,uuid,uuid,text,text,text,jsonb,integer,integer,jsonb,uuid,text,uuid,integer,integer,uuid,jsonb)to authenticated;
CREATE OR REPLACE FUNCTION app_private.assert_approved_pos_header(p_quote jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare proof app_private.fulfillment_approved_pos_quotes;entry record;binding app_private.fulfillment_selling_price_sellers;
 actor uuid;line jsonb;terms jsonb;
begin
 select * into proof from app_private.fulfillment_approved_pos_quotes where quote_id=(p_quote->>'id')::uuid;
 if proof.quote_id is null then raise exception 'approved_selling_price_required' using errcode='23514';end if;
 for entry in select key,value from jsonb_each(proof.expected_quote) loop
  if p_quote->entry.key is distinct from entry.value then raise exception 'approved_pos_price_evidence_mismatch' using errcode='23514';end if;
 end loop;
 if p_quote->>'status' in('cancelled','expired') then return;end if;
 actor:=app_private.require_selling_price_staff(proof.seller_tenant_id,true);
 if actor<>proof.actor_user_id then raise exception 'approved_pos_actor_changed' using errcode='42501';end if;
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=proof.seller_tenant_id and status='active';
 if binding.book_id is distinct from proof.book_id then raise exception 'approved_pos_prices_changed' using errcode='40001';end if;
 perform 1 from app_private.fulfillment_selling_price_variants l where l.seller_tenant_id=proof.seller_tenant_id
  and l.variant_id in(select (v->>'variant_id')::uuid from jsonb_array_elements(proof.line_prices)v) order by l.variant_id for share nowait;
 perform 1 from app_private.fulfillment_variant_packs p where p.variant_id in(select (v->>'variant_id')::uuid from jsonb_array_elements(proof.line_prices)v) order by p.variant_id for share nowait;
 perform 1 from public.product_variants v where v.id in(select (v->>'variant_id')::uuid from jsonb_array_elements(proof.line_prices)v) order by v.id for share nowait;
 if proof.price_mode='top_tier'then
 if not pg_try_advisory_xact_lock_shared(hashtextextended('named-price-sheet:'||app_private.company_quote_top_tier_source(proof.seller_tenant_id)::text||':top-tier',0))then raise exception 'top_tier_pos_prices_changed'using errcode='40001';end if;
 perform 1 from app_private.fulfillment_provider_price_sources s join public.fulfillment_provider_accounts p on p.id=s.provider_id where p.operator_tenant_id=proof.seller_tenant_id for share of s,p nowait;
 perform 1 from app_private.fulfillment_selling_price_sellers s where s.seller_tenant_id=app_private.company_quote_top_tier_source(proof.seller_tenant_id)for share nowait;
 perform 1 from app_private.fulfillment_named_price_sheets n where n.owner_tenant_id=app_private.company_quote_top_tier_source(proof.seller_tenant_id)and n.plan_key='top-tier'order by n.version for share nowait;
 end if;
 for line in select value from jsonb_array_elements(proof.line_prices)loop
  terms:=app_private.approved_selling_variant_price(proof.seller_tenant_id,(line->>'variant_id')::uuid,proof.price_mode);
  if terms is null or terms->'unit_price_cents' is distinct from line->'unit_price_cents' or
   terms->'link_version' is distinct from line->'link_version' or terms->'pack_count' is distinct from line->'pack_count' or
   coalesce(terms->>'offer_kind','standard') is distinct from coalesce(line->>'offer_kind','standard') or (proof.price_mode='top_tier' and (terms->'named_sheet' is distinct from line->'named_sheet' or terms->'named_source_index' is distinct from line->'named_source_index')) then
   raise exception 'approved_pos_prices_changed' using errcode='40001';end if;
 end loop;
 if p_quote->>'status'='consumed' then perform app_private.assert_pos_shipping_policy(p_quote);end if;
 if p_quote->>'status'='consumed' and exists(
  select 1 from public.pos_quote_lines l join public.batches b on b.id=l.batch_id
  join public.product_variants v on v.id=l.variant_id join public.products p on p.id=v.product_id
  where l.quote_id=proof.quote_id and (b.tenant_id<>proof.seller_tenant_id or v.tenant_id<>proof.seller_tenant_id or p.tenant_id<>proof.seller_tenant_id
    or b.deleted_at is not null or v.deleted_at is not null or p.deleted_at is not null or v.status<>'active' or p.status<>'active'
    or (b.expires_at is not null and b.expires_at<=now()) or not app_private.buyer_catalog_repack_lot_visible(b.id))
 ) then raise exception 'approved_pos_stock_changed' using errcode='40001';end if;
end$function$
;
CREATE OR REPLACE FUNCTION app_private.assert_approved_pos_lines()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare proof app_private.fulfillment_approved_pos_quotes;expected jsonb;actual jsonb;
begin
 select * into proof from app_private.fulfillment_approved_pos_quotes where quote_id=new.quote_id;
 if proof.quote_id is null then return null;end if;
 select jsonb_agg(value-(array['link_version','pack_count','offer_kind']||(case when proof.price_mode='top_tier'then array['named_sheet','named_source_index']else '{}'::text[]end)) order by value->>'variant_id') into expected from jsonb_array_elements(proof.line_prices);
 if exists(select 1 from public.pos_quote_lines l where l.quote_id=proof.quote_id group by l.variant_id having count(distinct l.unit_price_cents)<>1) then
  raise exception 'approved_pos_price_lines_mismatch' using errcode='23514';end if;
 select jsonb_agg(jsonb_build_object('variant_id',r.variant_id,'quantity',r.quantity,'unit_price_cents',r.unit_price,'line_total_cents',r.total) order by r.variant_id::text)
 into actual from(select l.variant_id,sum(l.quantity)::bigint quantity,min(l.unit_price_cents) unit_price,sum(l.line_total_cents)::bigint total
  from public.pos_quote_lines l where l.quote_id=proof.quote_id group by l.variant_id) r;
 if actual is distinct from expected then raise exception 'approved_pos_price_lines_mismatch' using errcode='23514';end if;
 return null;
end$function$
;
CREATE OR REPLACE FUNCTION public.read_approved_pos_quote_receipt(p_seller uuid, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_selling_price_staff(p_seller,false);result jsonb;
begin
 select jsonb_build_object('quote_id',q.id,'seller_tenant_id',q.client_tenant_id,'actor_user_id',q.actor_user_id,
  'request_id',q.request_id,'version',q.version,'status',q.status,'expires_at',q.expires_at,'currency',q.currency,
  'price_mode',e.price_mode,'book_id',e.book_id,'request_input',e.request_payload,'shipping_cents',q.shipping_cents,'subtotal_cents',q.subtotal_cents,'tax_cents',q.tax_cents,'total_cents',q.total_cents)
 into result from public.pos_quotes q join app_private.fulfillment_approved_pos_quotes e on e.quote_id=q.id
 where q.client_tenant_id=p_seller and q.actor_user_id=actor and q.request_id=p_request;
 if result->>'price_mode'='top_tier'then result:=result||jsonb_build_object('named_sheet',result->'request_input'->'named_sheet');end if;
 return result;
end$function$
;
commit;
