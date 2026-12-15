-- Generated from the inspected live item-tax quote; no legacy price overwrite.
begin;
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
      'pack_count',(selection->>'pack_count')::integer));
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
    select name into product_name from public.products where id = variant.product_id;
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
$function$;
CREATE OR REPLACE FUNCTION app_private.enforce_pos_organization_pricing()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists(select 1 from app_private.fulfillment_selling_price_sellers s where s.seller_tenant_id=new.client_tenant_id) then
    if new.selling_price_mode is null then
      if tg_op='UPDATE' and new.status in('cancelled','expired') then return new;end if;
      raise exception 'approved_selling_price_required' using errcode='23514';
    end if;
    perform app_private.assert_approved_pos_header(to_jsonb(new));return new;
  elsif new.selling_price_mode is not null then
    raise exception 'approved_pos_prices_changed' using errcode='40001';
  end if;
  if exists(
    select 1 from public.tenants tenant
    where tenant.id = new.client_tenant_id and app_private.organization_pricing_enabled(tenant.id)
  ) and not exists(
    select 1
    from public.bulk_buyer_accounts account
    where account.id = new.organization_account_id
      and account.tenant_id = new.client_tenant_id
      and account.active
      and account.pricing_tier = new.organization_pricing_tier
      and account.commercial_version = new.organization_commercial_version
  ) then
    raise exception 'pos_organization_tier_required' using errcode = '23514';
  end if;
  return new;
end
$function$;
revoke all on function public.pos_quote_approved(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,text,uuid,integer,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.pos_quote_approved(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,text,uuid,integer,integer,uuid) to authenticated;
commit;
