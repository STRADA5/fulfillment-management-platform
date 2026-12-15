-- Shared warehouse POS lane. Seller prices and physical warehouse custody are
-- separate identities. This proposal does not alter the legacy register lane.
begin;

create function app_private.shared_pos_catalog(p_client uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare setup jsonb; stock jsonb; result jsonb;
begin
 perform app_private.require_company_quote_actor(p_client);
 setup:=public.read_fulfillment_client_quote_setup(p_client);
 stock:=public.read_fulfillment_shared_stock(p_client,'all','',1);
 if (stock->>'total')::integer>200 then
  raise exception 'shared_pos_catalog_pagination_required' using errcode='23514';
 end if;
 -- Source price identities are read from the current registered warehouse
 -- book. Match exact code + complete specification, never a name/strength guess.
 with physical as materialized (
  select (r->>'product_id')::uuid product_id,(r->>'owner_id')::uuid owner_id,
   sum((r->>'packages_available')::bigint*(r->>'units_per_pack')::integer) available_units
  from jsonb_array_elements(stock->'rows')r group by 1,2
 ), source_owners as (
  select distinct f.operator_tenant_id owner_id from public.fulfillment_provider_accounts f
  join public.tenants t on t.id=f.operator_tenant_id and t.status='active'and t.deleted_at is null
  join public.fulfillment_provider_services s on s.provider_id=f.id and s.service_key='fulfillment'and s.status='enabled'
  where f.status='active'and(f.operator_tenant_id=p_client or exists(
   select 1 from public.fulfillment_client_relationships r
   join public.fulfillment_client_services cs on cs.relationship_id=r.id and cs.service_key='fulfillment'and cs.status='enabled'
   join public.fulfillment_client_entitlements e on e.client_tenant_id=r.client_tenant_id and e.status='active'
   where r.provider_id=f.id and r.client_tenant_id=p_client and r.status='active'))
 ), identities as materialized (
  select distinct variant.product_id,p.owner_id,coalesce(stock.available_units,0) available_units,
   source.value->>'source_code' source_code,source.value->>'specification' specification
  from source_owners p
  join app_private.fulfillment_selling_price_sellers seller on seller.seller_tenant_id=p.owner_id and seller.status='active'
  join app_private.fulfillment_selling_price_books book on book.id=seller.book_id
  join app_private.fulfillment_selling_price_variants mapping on mapping.seller_tenant_id=p.owner_id and mapping.book_id=book.id
  join public.product_variants variant on variant.id=mapping.variant_id and variant.tenant_id=p.owner_id and variant.deleted_at is null
  join public.products product on product.id=variant.product_id and product.tenant_id=p.owner_id and product.status='active'and product.deleted_at is null
  left join physical stock on stock.product_id=variant.product_id and stock.owner_id=p.owner_id
  cross join lateral (values(book.retail_rows->mapping.retail_index),(book.wholesale_rows->mapping.wholesale_index))source(value)
  where source.value is not null and source.value->>'catalog_status' is distinct from 'removed'
   and exists(select 1 from app_private.fulfillment_product_publication_events e where e.product_id=product.id and e.owner_tenant_id=p.owner_id)
 ), price_rows as (
  select 'retail'::text mode,x.ordinality-1 source_index,x.value source
   from jsonb_array_elements(setup->'retail_rows')with ordinality x(value,ordinality)
  union all select 'tier_2',x.ordinality-1,x.value
   from jsonb_array_elements(setup->'wholesale_rows')with ordinality x(value,ordinality)
  union all select 'top_tier',x.ordinality-1,x.value
   from jsonb_array_elements(coalesce(setup->'top_tier'->'rows','[]'::jsonb))with ordinality x(value,ordinality)
 ), matches as (
  select r.mode,r.source_index,i.product_id,i.owner_id,i.available_units
  from price_rows r join identities i on i.source_code=r.source->>'source_code'
   and i.specification=r.source->>'specification'
  where r.source->>'catalog_status' is distinct from 'removed'
 ), exact as (
  select mode,source_index,min(product_id::text)::uuid product_id,min(owner_id::text)::uuid owner_id,
   min(available_units) available_units
  from matches group by mode,source_index having count(distinct(product_id,owner_id))=1
 )
 select coalesce(jsonb_agg(to_jsonb(exact)order by mode,source_index),'[]'::jsonb) into result from exact;
 return jsonb_build_object('client_id',p_client,'setup',setup,'stock',stock,'price_stock_links',result);
end $$;
revoke all on function app_private.shared_pos_catalog(uuid) from public,anon,authenticated,service_role;

create function public.read_shared_pos_catalog(p_client uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin return app_private.shared_pos_catalog(p_client);end $$;
revoke all on function public.read_shared_pos_catalog(uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_shared_pos_catalog(uuid) to authenticated;

create table app_private.shared_pos_sales (
 id uuid primary key default gen_random_uuid(),client_id uuid not null references public.tenants(id),
 order_id uuid not null unique references public.orders(id),actor_id uuid not null references auth.users(id),
 request_id uuid not null,invoice_number text not null unique,
 request_input jsonb not null,snapshot jsonb not null,created_at timestamptz not null default clock_timestamp(),
 unique(actor_id,request_id)
);
create table app_private.shared_pos_sale_holds (
 sale_id uuid not null references app_private.shared_pos_sales(id),
 hold_id uuid not null unique references app_private.shared_stock_assembly_holds(id),
 primary key(sale_id,hold_id)
);
create index shared_pos_sales_company_recent on app_private.shared_pos_sales(client_id,created_at desc,id);
-- Durable warehouse work identity only. No supplier order or payment is
-- created here. See docs/shared-pos-stock-hold-scope.md for the inspected
-- existing hold routine and the owner's explicit POS/inventory-hold scope.
create table app_private.shared_pos_sale_stock_requests (
 sale_id uuid not null references app_private.shared_pos_sales(id),account_id uuid references public.bulk_buyer_accounts(id),
 request_id uuid not null,owner_id uuid not null references public.tenants(id),
 primary key(sale_id,owner_id)
);
create table app_private.shared_pos_sale_hold_source_reviews(
 sale_id uuid not null references app_private.shared_pos_sales(id),hold_id uuid not null references app_private.shared_stock_assembly_holds(id),
 review_id uuid not null references app_private.shared_pos_source_package_reviews(id),primary key(sale_id,hold_id,review_id)
);
alter table app_private.shared_pos_sales enable row level security;
alter table app_private.shared_pos_sale_holds enable row level security;
alter table app_private.shared_pos_sale_stock_requests enable row level security;
alter table app_private.shared_pos_sale_hold_source_reviews enable row level security;
revoke all on app_private.shared_pos_sales,app_private.shared_pos_sale_holds,app_private.shared_pos_sale_stock_requests,app_private.shared_pos_sale_hold_source_reviews from public,anon,authenticated,service_role;
create trigger shared_pos_sale_immutable before update or delete on app_private.shared_pos_sales
 for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_pos_sale_hold_immutable before update or delete on app_private.shared_pos_sale_holds
 for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_pos_sale_stock_request_immutable before update or delete on app_private.shared_pos_sale_stock_requests
 for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_pos_sale_hold_source_review_immutable before update or delete on app_private.shared_pos_sale_hold_source_reviews
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.guard_shared_pos_order_financials()returns trigger
language plpgsql security definer set search_path=''as $$
declare order_key uuid;
begin
 order_key:=(case when tg_table_name='orders'then to_jsonb(old)->>'id'else coalesce(to_jsonb(new)->>'order_id',to_jsonb(old)->>'order_id')end)::uuid;
 if exists(select 1 from app_private.shared_pos_sales where order_id=order_key)then
  if tg_table_name='order_items'or tg_op='DELETE'then
   raise exception 'shared_pos_invoice_financials_immutable'using errcode='42501';
  end if;
  if new.status='cancelled'and old.status<>'cancelled'and not exists(select 1 from app_private.shared_pos_sales s
   join app_private.shared_pos_sale_cancellations c on c.sale_id=s.id where s.order_id=old.id and c.transaction_id=pg_current_xact_id_if_assigned()
    and not exists(select 1 from app_private.shared_pos_cancel_closures x where x.sale_id=s.id))then
   raise exception 'shared_pos_cancellation_stock_review_required'using errcode='23514';end if;
  if(to_jsonb(new)-array['status','payment_status','compliance_hold','updated_at','shippo_order_id','shippo_sync_status','shippo_sync_attempts','shippo_sync_claim_token','shippo_sync_claimed_at','shippo_sync_lease_expires_at','shippo_sync_next_attempt_at','shippo_sync_last_error','shippo_synced_at'])is distinct from
    (to_jsonb(old)-array['status','payment_status','compliance_hold','updated_at','shippo_order_id','shippo_sync_status','shippo_sync_attempts','shippo_sync_claim_token','shippo_sync_claimed_at','shippo_sync_lease_expires_at','shippo_sync_next_attempt_at','shippo_sync_last_error','shippo_synced_at'])then
   raise exception 'shared_pos_invoice_financials_immutable'using errcode='42501';
  end if;
 end if;
 if tg_op='DELETE'then return old;end if;return new;
end $$;
revoke all on function app_private.guard_shared_pos_order_financials()from public,anon,authenticated,service_role;
create trigger protect_shared_pos_order_financials before update or delete on public.orders
 for each row execute function app_private.guard_shared_pos_order_financials();
create trigger protect_shared_pos_order_item_financials before insert or update or delete on public.order_items
 for each row execute function app_private.guard_shared_pos_order_financials();

create function app_private.shared_pos_sale_review(p_client uuid,p_data jsonb)returns jsonb
language plpgsql security invoker set search_path='' as $$
declare catalog jsonb;setup jsonb;line jsonb;source jsonb;link jsonb;key text;amount bigint;subtotal bigint:=0;tax bigint:=0;
 qty integer;size integer;idx integer;mode text;lines jsonb:='[]';seen text[]:='{}';identity text;
 settings app_private.fulfillment_quote_invoice_settings;category text;rate integer;stock_units bigint;named_owner uuid;
begin
 if p_data is null or jsonb_typeof(p_data)<>'object' or
  not(p_data?&array['book_id','binding_version','price_mode','customer_name','customer_email','lines','reviewed']) or
  p_data-array['book_id','binding_version','price_mode','customer_name','customer_email','lines','reviewed','named_sheet']<>'{}'::jsonb or
  p_data->'reviewed' is distinct from 'true'::jsonb or jsonb_typeof(p_data->'customer_name') is distinct from 'string' or
  length(btrim(p_data->>'customer_name')) not between 2 and 120 or p_data->>'customer_name'~'[[:cntrl:]]' or
  (p_data->'customer_email'<>'null'::jsonb and (jsonb_typeof(p_data->'customer_email') is distinct from 'string' or length(p_data->>'customer_email')>254 or p_data->>'customer_email'!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')) or
  jsonb_typeof(p_data->'lines') is distinct from 'array' or jsonb_array_length(p_data->'lines')not between 1 and 50
 then raise exception 'shared_pos_sale_invalid'using errcode='22023';end if;
 mode:=p_data->>'price_mode';
 if mode is null or mode not in('retail','tier_2','top_tier')then raise exception 'shared_pos_sale_invalid'using errcode='22023';end if;
 if mode='top_tier'then
  named_owner:=app_private.company_quote_top_tier_source(p_client);
  if named_owner is null or not pg_try_advisory_xact_lock_shared(hashtextextended('named-price-sheet:'||named_owner::text||':top-tier',0))then
   raise exception 'shared_pos_sale_prices_changed'using errcode='40001';end if;
 end if;
 catalog:=app_private.shared_pos_catalog(p_client);setup:=catalog->'setup';
 if p_data->'book_id' is distinct from setup->'book_id' or p_data->'binding_version' is distinct from setup->'binding_version' or
  (mode='top_tier')is distinct from(p_data?'named_sheet')or(mode='top_tier'and p_data->'named_sheet'is distinct from setup->'top_tier'->'reference')
 then raise exception 'shared_pos_sale_prices_changed'using errcode='40001';end if;
 select * into settings from app_private.fulfillment_quote_invoice_settings where tenant_id=p_client and enabled for share;
 if settings.tenant_id is null then raise exception 'shared_pos_invoice_settings_required'using errcode='42501';end if;
 for line in select value from jsonb_array_elements(p_data->'lines')loop
  if jsonb_typeof(line)<>'object'or not(line?&array['source_index','units_per_pack','quantity','backorder'])or
   line-array['source_index','units_per_pack','quantity','backorder']<>'{}'::jsonb or
   jsonb_typeof(line->'source_index')is distinct from 'number'or line->>'source_index'!~'^(0|[1-9][0-9]{0,2})$'or
   jsonb_typeof(line->'units_per_pack')is distinct from 'number'or line->>'units_per_pack'not in('1','6','10','12','100')or
   jsonb_typeof(line->'quantity')is distinct from 'number'or line->>'quantity'!~'^[1-9][0-9]{0,3}$'or
   jsonb_typeof(line->'backorder')is distinct from 'boolean'
  then raise exception 'shared_pos_sale_item_invalid'using errcode='22023';end if;
  idx:=(line->>'source_index')::integer;size:=(line->>'units_per_pack')::integer;qty:=(line->>'quantity')::integer;
  identity:=idx::text||':'||size::text;
  if identity=any(seen)then raise exception 'shared_pos_sale_duplicate_item'using errcode='22023';end if;seen:=array_append(seen,identity);
  source:=case mode when 'retail'then setup->'retail_rows'->idx when 'tier_2'then setup->'wholesale_rows'->idx else setup->'top_tier'->'rows'->idx end;
  key:=case size when 1 then 'single'when 6 then 'six'when 10 then 'ten'when 12 then 'twelve'else 'hundred'end;
  amount:=case mode when 'tier_2'then(source->'tier_2'->>key)::bigint else(source->'prices'->>key)::bigint end;
  select value into link from jsonb_array_elements(catalog->'price_stock_links')where value->>'mode'=mode and(value->>'source_index')::integer=idx;
  if source is null or source->>'catalog_status'='removed'or amount is null or amount not between 1 and 100000000 or link is null
  then raise exception 'shared_pos_sale_identity_or_price_required'using errcode='23514';end if;
  select c.slug into category from public.products p join public.product_categories c on c.id=p.category_id and c.tenant_id=p.tenant_id
   where p.id=(link->>'product_id')::uuid and p.tenant_id=(link->>'owner_id')::uuid and p.status='active'and p.deleted_at is null;
  rate:=(settings.category_tax_rates->>category)::integer;
  if rate is null then raise exception 'shared_pos_sale_tax_review_required'using errcode='23514';end if;
  subtotal:=subtotal+amount*qty;tax:=tax+(amount*qty*rate+5000)/10000;
  if subtotal+tax>2000000000 then raise exception 'shared_pos_sale_total_invalid'using errcode='22023';end if;
  stock_units:=(link->>'available_units')::bigint;
  if line->'backorder'='false'::jsonb and size::bigint*qty>stock_units then
   raise exception 'shared_pos_sale_stock_changed'using errcode='40001';end if;
  lines:=lines||jsonb_build_array(line||(link-array['mode','source_index'])||jsonb_build_object(
   'name',source->>'name','source_code',source->>'source_code','specification',source->>'specification',
   'unit_price_cents',amount,'line_total_cents',amount*qty,'category',category,'tax_basis_points',rate));
 end loop;
 return jsonb_build_object('client_id',p_client,'company_name',(select name from public.tenants where id=p_client),'request_input',p_data,'lines',lines,'currency','USD',
  'subtotal_cents',subtotal,'shipping_cents',0,'tax_cents',tax,'total_cents',subtotal+tax,
  'payment_status','unpaid','fulfillment_status','awaiting_stock_and_payment_review');
end $$;
revoke all on function app_private.shared_pos_sale_review(uuid,jsonb)from public,anon,authenticated,service_role;

create function public.review_shared_pos_sale(p_client uuid,p_data jsonb)returns jsonb
language plpgsql volatile security definer set search_path=''as $$
begin return app_private.shared_pos_sale_review(p_client,p_data);end $$;
revoke all on function public.review_shared_pos_sale(uuid,jsonb)from public,anon,authenticated,service_role;
grant execute on function public.review_shared_pos_sale(uuid,jsonb)to authenticated;

-- Issuing a sale is deliberately separate from charging a customer. The source
-- package hold uses the existing assembly authority and never asserts packing
-- or quality inspection occurred. Fully backordered lines do not touch stock.
create function public.issue_shared_pos_sale(p_client uuid,p_request uuid,p_review jsonb)returns jsonb
language plpgsql security definer set search_path=''as $$
<<shared_sale_issue>>
declare actor uuid:=app_private.require_company_quote_actor(p_client);prior app_private.shared_pos_sales;
 actual jsonb;entry jsonb;scope record;account_id uuid;source_context jsonb;held jsonb;holds jsonb:='[]';
 sale_id uuid:=gen_random_uuid();order_id uuid:=gen_random_uuid();invoice text;result jsonb;source_location uuid;source_locations integer;
 stock_requests jsonb:='[]';source_account public.bulk_buyer_accounts;target record;source_variant uuid;target_count integer;
 source_terms jsonb;approved_source app_private.shared_pos_source_package_reviews;source_reviews jsonb:='[]';group_reviews uuid[];review_id uuid;previous_hold_count integer;
begin
 if p_request is null or p_review is null or jsonb_typeof(p_review)<>'object'then raise exception 'shared_pos_sale_invalid'using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('shared-pos-sale:'||actor::text||':'||p_request::text,0));
 select * into prior from app_private.shared_pos_sales where actor_id=actor and request_id=p_request;
 if prior.id is not null then
  if prior.client_id<>p_client or prior.request_input is distinct from p_review then raise exception 'shared_pos_sale_request_changed'using errcode='40001';end if;
  return prior.snapshot;
 end if;
 perform app_private.require_selling_price_staff(p_client,true);
 if not(app_private.has_fulfillment_client_capability(actor,p_client,'client.sales.create')or
  app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.checkout')or
  app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage')or exists(
   select 1 from public.fulfillment_provider_accounts provider where provider.operator_tenant_id=p_client and provider.status='active'
    and app_private.is_fulfillment_provider_manager(actor,provider.id)))then
  raise exception 'shared_pos_sale_access_denied'using errcode='42501';end if;
 actual:=app_private.shared_pos_sale_review(p_client,p_review->'request_input');
 if actual is distinct from p_review then raise exception 'shared_pos_sale_review_changed'using errcode='40001';end if;
 -- Lock each approved company link and real current-actor buyer membership.
 -- No synthetic buyer, tenant grant or actor substitution is introduced.
 for scope in select distinct(value->>'owner_id')::uuid owner_id from jsonb_array_elements(actual->'lines')loop
  account_id:=null;source_context:=null;source_location:=null;
  if scope.owner_id=p_client then
   select count(*),min(l.id::text)::uuid into source_locations,source_location
    from public.fulfillment_locations l join public.fulfillment_provider_accounts provider on provider.id=l.provider_id and provider.operator_tenant_id=p_client and provider.status='active'
    where l.status='active'and exists(select 1 from public.fulfillment_stock_balances s where s.location_id=l.id and s.stock_owner_tenant_id=p_client and s.custodian_provider_id=provider.id);
   if source_locations<>1 then raise exception 'shared_pos_source_selection_required'using errcode='23514';end if;
   source_context:=app_private.buyer_source_target_context(scope.owner_id,source_location);
   perform app_private.require_fulfillment_package_reviewer(scope.owner_id,(source_context->>'provider_id')::uuid,source_location);
  else
  select link.buyer_account_id into account_id from app_private.client_supplier_accounts link
   join public.bulk_buyer_accounts a on a.id=link.buyer_account_id and a.tenant_id=link.supplier_tenant_id and a.active
   where link.client_tenant_id=p_client and link.supplier_tenant_id=scope.owner_id and link.status='active'
   order by link.id limit 1 for share of link,a;
  if account_id is null then raise exception 'shared_pos_supplier_connection_required'using errcode='42501';end if;
  perform app_private.lock_customer_order_intent_account(account_id);
  if(select pricing_tier='internal_cost'from public.bulk_buyer_accounts where id=account_id)then
   if not exists(select 1 from app_private.buyer_internal_account_bindings b where b.account_id=shared_sale_issue.account_id and b.client_tenant_id=p_client)then
    raise exception 'shared_pos_internal_client_mismatch'using errcode='42501';end if;
  end if;
  select fulfillment_location_id into source_location from public.bulk_buyer_accounts where id=account_id;
  source_context:=app_private.buyer_source_target_context(scope.owner_id,source_location);
  end if;
  previous_hold_count:=jsonb_array_length(holds);
  for entry in select jsonb_build_object('product_id',d.product_id,'targets',jsonb_object_agg(d.size,d.quantity))
   from(select(value->>'product_id')::uuid product_id,value->>'units_per_pack' size,sum((value->>'quantity')::integer)quantity
    from jsonb_array_elements(actual->'lines')where(value->>'owner_id')::uuid=scope.owner_id and value->'backorder'='false'::jsonb
    group by value->>'product_id',value->>'units_per_pack')d
   group by d.product_id order by d.product_id loop
   group_reviews:='{}';
   if account_id is not null then
    select * into source_account from public.bulk_buyer_accounts where id=account_id;
    for target in select *from jsonb_each(entry->'targets')loop
     select count(*),min(v.id::text)::uuid into target_count,source_variant from app_private.fulfillment_variant_packs pack
      join public.product_variants v on v.id=pack.variant_id and v.product_id=pack.product_id and v.tenant_id=scope.owner_id and v.sku=pack.sku and v.status='active'and v.public_visible and v.deleted_at is null
      where pack.product_id=(entry->>'product_id')::uuid and pack.units_per_pack=target.key::integer and not pack.inventory_only;
     if target_count<>1 then raise exception 'shared_pos_supplier_package_identity_required'using errcode='23514';end if;
     source_terms:=app_private.shared_pos_source_package_terms(source_account,source_variant);
     select r.*into approved_source from app_private.shared_pos_source_package_reviews r where r.account_id=shared_sale_issue.account_id and r.variant_id=source_variant order by r.created_at desc,r.id desc limit 1;
     if approved_source.id is null or approved_source.terms is distinct from source_terms then raise exception 'shared_pos_source_package_review_required'using errcode='23514';end if;
     group_reviews:=array_append(group_reviews,approved_source.id);
    end loop;
   end if;
   held:=app_private.stage_shared_stock_assembly_hold(scope.owner_id,(source_context->>'provider_id')::uuid,
    source_location,
    (entry->>'product_id')::uuid,entry->'targets',gen_random_uuid(),account_id);
   holds:=holds||jsonb_build_array(held);
   foreach review_id in array group_reviews loop source_reviews:=source_reviews||jsonb_build_array(jsonb_build_object('hold_id',held->>'hold_id','review_id',review_id));end loop;
  end loop;
  if jsonb_array_length(holds)>previous_hold_count then stock_requests:=stock_requests||jsonb_build_array(jsonb_build_object('owner_id',scope.owner_id,'account_id',account_id,'request_id',p_request));end if;
 end loop;
 invoice:='SFI-'||lpad(nextval('app_private.fulfillment_quote_invoice_number_sequence')::text,8,'0');
 insert into public.orders(id,tenant_id,order_number,email,status,payment_status,currency,subtotal_cents,tax_cents,shipping_cents,total_cents,compliance_hold,fulfillment_method,shipping_address,notes)
 values(order_id,p_client,invoice,actual->'request_input'->>'customer_email','awaiting_payment','pending','USD',
  (actual->>'subtotal_cents')::integer,(actual->>'tax_cents')::integer,0,(actual->>'total_cents')::integer,true,'local_pickup',
  jsonb_build_object('name',actual->'request_input'->>'customer_name','fulfillment_method','local_handover'),
  'Shared warehouse POS invoice. Unpaid; source package assembly and procurement require review.');
 for entry in select value from jsonb_array_elements(actual->'lines')loop
  -- These are seller-owned financial snapshots, not counterfeit seller-owned
  -- warehouse products. Composite product/variant/batch tenant FKs stay intact.
  insert into public.order_items(tenant_id,order_id,product_name,sku,quantity,unit_price_cents,total_cents)
  values(p_client,order_id,(entry->>'name')||' · '||(entry->>'specification')||case when entry->>'units_per_pack'='1'then' · Single'else' · Pack of '||(entry->>'units_per_pack')end,entry->>'source_code',
   (entry->>'quantity')::integer,(entry->>'unit_price_cents')::integer,(entry->>'line_total_cents')::integer);
 end loop;
 result:=actual||jsonb_build_object('sale_id',sale_id,'order_id',order_id,'actor_id',actor,'request_id',p_request,
  'invoice_number',invoice,'holds',holds,'stock_requests',stock_requests,'issued_at',clock_timestamp(),'generation_source','staff_standard',
  'stock_reserved',jsonb_array_length(holds)>0,'payment_status','unpaid','payments_changed',false);
 insert into app_private.shared_pos_sales(id,client_id,order_id,actor_id,request_id,invoice_number,request_input,snapshot)
 values(sale_id,p_client,order_id,actor,p_request,invoice,p_review,result);
 for entry in select value from jsonb_array_elements(holds)loop
  insert into app_private.shared_pos_sale_holds values(sale_id,(entry->>'hold_id')::uuid);
 end loop;
 for entry in select value from jsonb_array_elements(stock_requests)loop
  insert into app_private.shared_pos_sale_stock_requests values(sale_id,(entry->>'account_id')::uuid,(entry->>'request_id')::uuid,(entry->>'owner_id')::uuid);
 end loop;
 for entry in select value from jsonb_array_elements(source_reviews)loop
  insert into app_private.shared_pos_sale_hold_source_reviews values(sale_id,(entry->>'hold_id')::uuid,(entry->>'review_id')::uuid);
 end loop;
 perform app_private.require_company_quote_actor(p_client);
 return result;
exception when lock_not_available then raise exception 'shared_pos_sale_busy'using errcode='40001';
end $$;
revoke all on function public.issue_shared_pos_sale(uuid,uuid,jsonb)from public,anon,authenticated,service_role;
grant execute on function public.issue_shared_pos_sale(uuid,uuid,jsonb)to authenticated;

create function public.read_shared_pos_sale(p_client uuid,p_sale uuid default null,p_request uuid default null)returns jsonb
language plpgsql volatile security definer set search_path=''as $$
declare actor uuid:=app_private.require_company_quote_actor(p_client);result jsonb;
begin
 if(p_sale is null)=(p_request is null)then raise exception 'shared_pos_sale_selector_invalid'using errcode='22023';end if;
 select snapshot into result from app_private.shared_pos_sales where client_id=p_client
  and((id=p_sale)or(request_id=p_request and actor_id=actor));
 return result;
end $$;
revoke all on function public.read_shared_pos_sale(uuid,uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_shared_pos_sale(uuid,uuid,uuid)to authenticated;

create function public.list_shared_pos_sales(p_client uuid)returns jsonb
language plpgsql volatile security definer set search_path=''as $$
begin
 perform app_private.require_company_quote_actor(p_client);
 return coalesce((select jsonb_agg(x.snapshot order by x.created_at desc,x.id)from(
  select id,created_at,snapshot from app_private.shared_pos_sales where client_id=p_client order by created_at desc,id limit 50)x),'[]'::jsonb);
end $$;
revoke all on function public.list_shared_pos_sales(uuid)from public,anon,authenticated,service_role;
grant execute on function public.list_shared_pos_sales(uuid)to authenticated;

commit;
