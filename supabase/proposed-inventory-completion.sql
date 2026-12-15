begin;
-- Reviewed append-only supplier-lot corrections for unused quarantined receipts.
-- Original receipts, physical quantities, expiry and stock ledgers stay intact.
create table app_private.fulfillment_receipt_traceability_corrections(
 id uuid primary key default gen_random_uuid(),
 receipt_id uuid not null references app_private.fulfillment_package_receipts(id),
 version integer not null check(version>0),
 actor_id uuid not null references auth.users(id),request_id uuid not null,
 supplier_lot_number text not null check(length(supplier_lot_number)between 1 and 120),
 payload jsonb not null,result jsonb not null,created_at timestamptz not null default clock_timestamp(),
 unique(receipt_id,version),unique(actor_id,request_id)
);
alter table app_private.fulfillment_receipt_traceability_corrections enable row level security;
revoke all on app_private.fulfillment_receipt_traceability_corrections from public,anon,authenticated,service_role;
create trigger protect_fulfillment_receipt_traceability_corrections before update or delete
 on app_private.fulfillment_receipt_traceability_corrections for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.fulfillment_effective_supplier_lot(p_receipt uuid)returns text
language sql stable security invoker set search_path=''as $$
 select coalesce((select c.supplier_lot_number from app_private.fulfillment_receipt_traceability_corrections c
  where c.receipt_id=r.id order by c.version desc limit 1),r.supplier_lot_number)
 from app_private.fulfillment_package_receipts r where r.id=p_receipt
$$;
revoke all on function app_private.fulfillment_effective_supplier_lot(uuid)from public,anon,authenticated,service_role;

create function public.read_fulfillment_receipt_traceability(p_owner uuid,p_custodian uuid,p_location uuid,p_receipt uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
 r app_private.fulfillment_package_receipts;b public.batches;c app_private.fulfillment_receipt_traceability_corrections;
begin
 select * into r from app_private.fulfillment_package_receipts where id=p_receipt and owner_tenant_id=p_owner
  and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
 if not found then raise exception 'receipt_traceability_unavailable'using errcode='42501';end if;
 select * into strict b from public.batches where id=r.batch_id for share;
 perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
 select * into c from app_private.fulfillment_receipt_traceability_corrections where receipt_id=r.id order by version desc limit 1;
 return jsonb_build_object('actor_id',actor,'owner_id',p_owner,'custodian_id',p_custodian,'location_id',p_location,
  'receipt_id',r.id,'batch_id',b.id,'variant_id',r.variant_id,'sku',r.sku,'package_count',r.package_count,
  'units_per_pack',r.units_per_pack,'expires_at',r.expires_at,'internal_batch_reference',b.lot_number,
  'original_supplier_lot',r.supplier_lot_number,'supplier_lot',coalesce(c.supplier_lot_number,r.supplier_lot_number),
  'version',coalesce(c.version,0),'batch_updated_at',b.updated_at,
  'eligible',b.tenant_id=p_owner and b.variant_id=r.variant_id and b.status='quarantined'and b.quantity_available=0
   and b.quantity_received=r.package_count and b.deleted_at is null
   and not exists(select 1 from app_private.fulfillment_package_quality_events where receipt_id=r.id)
   and not exists(select 1 from public.fulfillment_stock_ledger where batch_id=b.id)
   and not exists(select 1 from public.fulfillment_stock_balances where batch_id=b.id)
   and not exists(select 1 from public.order_inventory_reservations where batch_id=b.id),
  'last_correction',case when c.id is null then null else c.result end);
end $$;
revoke all on function public.read_fulfillment_receipt_traceability(uuid,uuid,uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_receipt_traceability(uuid,uuid,uuid,uuid)to authenticated;

create function public.correct_fulfillment_receipt_supplier_lot(p_owner uuid,p_custodian uuid,p_location uuid,p_receipt uuid,
 p_expected jsonb,p_lot text,p_reference text,p_reason text,p_request uuid,p_reviewed boolean)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
 r app_private.fulfillment_package_receipts;b public.batches;current_review jsonb;payload jsonb;previous jsonb;result jsonb;
 correction uuid:=gen_random_uuid();lot text:=btrim(p_lot);reference text:=btrim(p_reference);reason text:=btrim(p_reason);
 next_stamp timestamptz;
begin
 if p_reviewed is distinct from true or p_expected is null or jsonb_typeof(p_expected)<>'object' or p_request is null
  or lot is null or length(lot)not between 1 and 120 or lot~'[[:cntrl:]]'
  or reference is null or length(reference)not between 1 and 120 or reference~'[[:cntrl:]]'
  or reason is null or length(reason)not between 1 and 2000 then
  raise exception 'receipt_traceability_input_invalid'using errcode='22023';end if;
 payload:=jsonb_build_object('owner_id',p_owner,'custodian_id',p_custodian,'location_id',p_location,'receipt_id',p_receipt,
  'expected',p_expected,'supplier_lot',lot,'reference',reference,'reason',reason);
 previous:=app_private.begin_fulfillment_access_request(actor,p_request,'correct_receipt_supplier_lot',payload);
 perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
 if previous is not null then return previous;end if;
 select * into r from app_private.fulfillment_package_receipts where id=p_receipt and owner_tenant_id=p_owner
  and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
 if not found then raise exception 'receipt_traceability_unavailable'using errcode='42501';end if;
 select * into strict b from public.batches where id=r.batch_id for update;
 current_review:=public.read_fulfillment_receipt_traceability(p_owner,p_custodian,p_location,p_receipt);
 if current_review is distinct from p_expected then raise exception 'receipt_traceability_changed'using errcode='40001';end if;
 if current_review->>'eligible' is distinct from 'true' or lot=current_review->>'supplier_lot' then
  raise exception 'receipt_traceability_unused_quarantine_required'using errcode='23514';end if;
 next_stamp:=clock_timestamp();
 result:=jsonb_build_object('correction_id',correction,'receipt_id',r.id,'batch_id',b.id,'actor_id',actor,'request_id',p_request,
  'owner_id',p_owner,'custodian_id',p_custodian,'location_id',p_location,'version',(current_review->>'version')::integer+1,
  'old_supplier_lot',current_review->>'supplier_lot','supplier_lot',lot,'reference',reference,'reason',reason,
  'package_count',r.package_count,'units_per_pack',r.units_per_pack,'expires_at',r.expires_at,'batch_updated_at',next_stamp);
 insert into app_private.fulfillment_receipt_traceability_corrections(id,receipt_id,version,actor_id,request_id,supplier_lot_number,payload,result)
 values(correction,r.id,(current_review->>'version')::integer+1,actor,p_request,lot,payload,result);
 -- Invalidate pre-correction quality forms without altering immutable receipt
 -- identity, quantity, expiry or the stock ledger.
 update public.batches set updated_at=next_stamp where id=b.id;
 perform app_private.finish_fulfillment_access_request(actor,p_request,'correct_receipt_supplier_lot',payload,result);
 return result;
end $$;
revoke all on function public.correct_fulfillment_receipt_supplier_lot(uuid,uuid,uuid,uuid,jsonb,text,text,text,uuid,boolean)from public,anon,authenticated,service_role;
grant execute on function public.correct_fulfillment_receipt_supplier_lot(uuid,uuid,uuid,uuid,jsonb,text,text,text,uuid,boolean)to authenticated;

create function public.read_fulfillment_receipt_traceability_result(p_owner uuid,p_custodian uuid,p_location uuid,p_receipt uuid,p_request uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);result jsonb;
begin
 select c.result into result from app_private.fulfillment_receipt_traceability_corrections c
 join app_private.fulfillment_package_receipts r on r.id=c.receipt_id
 where c.actor_id=actor and c.request_id=p_request and r.id=p_receipt and r.owner_tenant_id=p_owner
  and r.custodian_provider_id is not distinct from p_custodian and r.location_id=p_location;
 return result;
end $$;
revoke all on function public.read_fulfillment_receipt_traceability_result(uuid,uuid,uuid,uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_receipt_traceability_result(uuid,uuid,uuid,uuid,uuid)to authenticated;

do $guard$begin if md5(replace(pg_get_functiondef('public.read_fulfillment_package_quality(uuid,uuid,uuid,uuid)'::regprocedure),E'\r\n',E'\n'))<>'acc0adb672f7c6ea1a7fedd18501237f' then raise exception 'receipt_reader_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.read_fulfillment_package_quality(p_owner uuid, p_custodian uuid, p_location uuid, p_receipt uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  receipt app_private.fulfillment_package_receipts; batch public.batches; event app_private.fulfillment_package_quality_events;
begin
  select * into receipt from app_private.fulfillment_package_receipts where id=p_receipt and owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if not found then raise exception 'fulfillment_quality_receipt_unavailable' using errcode='23514'; end if;
  select * into batch from public.batches where id=receipt.batch_id for share;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  select * into event from app_private.fulfillment_package_quality_events where receipt_id=p_receipt;
  return jsonb_build_object('receipt_id',receipt.id,'batch_id',batch.id,'owner_tenant_id',p_owner,
    'custodian_provider_id',p_custodian,'location_id',p_location,'variant_id',receipt.variant_id,'sku',receipt.sku,
    'units_per_pack',receipt.units_per_pack,'package_count',receipt.package_count,'item_count',receipt.item_count,
    'supplier_lot_number',app_private.fulfillment_effective_supplier_lot(receipt.id),'receiving_reference',receipt.receiving_reference,
    'manufactured_at',receipt.manufactured_at,'expires_at',receipt.expires_at,'condition_notes',receipt.condition_notes,
    'batch_updated_at',batch.updated_at,'current_batch_status',batch.status,'current_batch_quantity_available',batch.quantity_available,
    'current_source_quantity',coalesce((select quantity_on_hand from public.fulfillment_stock_balances
      where stock_owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=batch.id),0),
    'review',case when event.id is null then null else jsonb_build_object('quality_event_id',event.id,'decision',event.decision,
      'inspection_reference',event.inspection_reference,'review_notes',event.review_notes,'actor_user_id',event.actor_user_id,
      'reviewed_at',event.created_at) end);
end $function$
;
do $guard$begin if md5(replace(pg_get_functiondef('public.read_fulfillment_package_receipts(uuid,uuid,uuid,integer)'::regprocedure),E'\r\n',E'\n'))<>'7c0020e4f39ad71c832d0f513ce2a714' then raise exception 'receipt_reader_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.read_fulfillment_package_receipts(p_owner uuid, p_custodian uuid, p_location uuid, p_page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_fulfillment_package_receiver(p_owner,p_custodian,p_location); rows jsonb;
begin
  if p_page is null or p_page not between 1 and 1000000 then
    raise exception 'fulfillment_receiving_page_invalid' using errcode='22023';
  end if;
  select coalesce(jsonb_agg(item order by created_at desc,id),'[]'::jsonb) into rows from (
    select r.id,r.created_at,jsonb_build_object('receipt_id',r.id,'batch_id',r.batch_id,'variant_id',r.variant_id,
      'sku',r.sku,'units_per_pack',r.units_per_pack,'package_count',r.package_count,'item_count',r.item_count,
      'receiving_reference',r.receiving_reference,'supplier_lot_number',app_private.fulfillment_effective_supplier_lot(r.id),
      'manufactured_at',r.manufactured_at,'expires_at',r.expires_at,'expired_at_receipt',r.expired_at_receipt,
      'condition_notes',r.condition_notes,'actor_user_id',r.actor_user_id,'received_at',r.created_at,
      'current_batch_status',b.status,'current_quantity_available',b.quantity_available) item
    from app_private.fulfillment_package_receipts r join public.batches b on b.id=r.batch_id
    where r.owner_tenant_id=p_owner and r.custodian_provider_id is not distinct from p_custodian and r.location_id=p_location
    order by r.created_at desc,r.id limit 50 offset ((p_page-1)*50)
  ) page_rows;
  return jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'page',p_page,'page_size',50,'receipts',rows);
end $function$
;

do $guard$begin if md5(replace(pg_get_functiondef('public.read_fulfillment_shared_stock(uuid,text,text,integer)'::regprocedure),E'\r\n',E'\n'))<>'78ab332bb8468772fd0ca10cacb7e751'then raise exception 'shared_stock_supplier_lot_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.read_fulfillment_shared_stock(p_client uuid, p_category text DEFAULT 'all'::text, p_query text DEFAULT ''::text, p_page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare workspace jsonb; owners uuid[]; providers uuid[];
begin
 workspace:=app_private.require_fulfillment_workspace(p_client);
 if p_category is null or (p_category<>'all' and not app_private.valid_inventory_category(p_category))
 or p_query is null or length(p_query)>100 or p_page is null or p_page not between 1 and 1000000
 then raise exception 'shared_stock_filter_invalid' using errcode='22023';end if;
 select array_agg(distinct f.operator_tenant_id),array_agg(distinct f.id) into owners,providers
 from public.fulfillment_provider_accounts f
 join public.tenants t on t.id=f.operator_tenant_id and t.status='active' and t.deleted_at is null
 join public.fulfillment_provider_services service on service.provider_id=f.id and service.service_key='fulfillment' and service.status='enabled'
 where f.status='active' and (f.operator_tenant_id=p_client or exists(
  select 1 from public.fulfillment_client_relationships r
  join public.fulfillment_client_entitlements e on e.client_tenant_id=r.client_tenant_id and e.status='active'
  join public.fulfillment_client_services service on service.relationship_id=r.id and service.service_key='fulfillment' and service.status='enabled'
  where r.client_tenant_id=p_client and r.provider_id=f.id and r.status='active'));
 return (with stock as materialized (
  select s.id as balance_id,b.id as batch_id,p.id as product_id,app_private.fulfillment_blend_display_name(p.name,(select coalesce(book.wholesale_rows->mapping.wholesale_index->>'source_code',book.retail_rows->mapping.retail_index->>'source_code') from app_private.fulfillment_selling_price_variants mapping join app_private.fulfillment_selling_price_books book on book.id=mapping.book_id join app_private.fulfillment_selling_price_sellers seller on seller.seller_tenant_id=mapping.seller_tenant_id and seller.book_id=mapping.book_id and seller.status='active' where mapping.variant_id=v.id and mapping.seller_tenant_id=p.tenant_id limit 1)) as product_name,v.sku,
   coalesce((select coalesce(book.wholesale_rows->mapping.wholesale_index->>'specification',book.retail_rows->mapping.retail_index->>'specification')
    from app_private.fulfillment_selling_price_variants mapping join app_private.fulfillment_selling_price_books book on book.id=mapping.book_id
    join app_private.fulfillment_selling_price_sellers seller on seller.seller_tenant_id=mapping.seller_tenant_id and seller.book_id=mapping.book_id and seller.status='active'
    where mapping.variant_id=v.id and mapping.seller_tenant_id=p.tenant_id limit 1),'') as specification,
   coalesce(c.slug,'unclassified') as category,owner.id as owner_id,owner.name as owner_name,
   l.name as location_name,coalesce((select app_private.fulfillment_effective_supplier_lot(receipt.id) from app_private.fulfillment_package_receipts receipt where receipt.batch_id=b.id),b.lot_number) as lot_number,b.lot_number as internal_batch_reference,b.expires_at,b.status,
   pack.units_per_pack,s.quantity_on_hand as packages_on_hand,
   case when b.status='available' and (b.expires_at is null or b.expires_at>current_date)
    and app_private.buyer_catalog_repack_lot_visible(b.id)
    then least(b.quantity_available,s.quantity_on_hand) else 0 end as packages_available
  from public.fulfillment_stock_balances s join public.batches b on b.id=s.batch_id and b.tenant_id=s.stock_owner_tenant_id
  join public.products p on p.id=b.product_id and p.tenant_id=b.tenant_id and p.status='active' and p.deleted_at is null
  join public.product_variants v on v.id=b.variant_id and v.product_id=p.id and v.tenant_id=p.tenant_id and v.deleted_at is null
  join app_private.fulfillment_variant_packs pack on pack.variant_id=v.id and pack.product_id=p.id and pack.sku=v.sku
  join public.tenants owner on owner.id=s.stock_owner_tenant_id
  join public.fulfillment_locations l on l.id=s.location_id and l.status='active'
  left join public.product_categories c on c.id=p.category_id and c.tenant_id=p.tenant_id
  where s.stock_owner_tenant_id=any(coalesce(owners,'{}'::uuid[]))
   and s.custodian_provider_id=any(coalesce(providers,'{}'::uuid[])) and l.provider_id=s.custodian_provider_id and b.deleted_at is null
   and s.quantity_on_hand>0 and exists(select 1 from app_private.fulfillment_product_publication_events e where e.owner_tenant_id=p.tenant_id and e.product_id=p.id)
   and (p_category='all' or c.slug=p_category)
 ), filtered as (
  select * from stock where position(lower(btrim(p_query)) in lower(product_name||' '||specification||' '||coalesce(sku,'')||' '||lot_number||' '||internal_batch_reference||' '||owner_name||' '||location_name))>0
   or (regexp_replace(lower(p_query),'[^a-z0-9]','','g')<>'' and position(regexp_replace(lower(p_query),'[^a-z0-9]','','g') in regexp_replace(lower(product_name||' '||specification||' '||coalesce(sku,'')||' '||lot_number||' '||internal_batch_reference),'[^a-z0-9]','','g'))>0)
 ), rows as (
  select * from filtered order by product_name,sku,expires_at nulls last,batch_id limit 200 offset (p_page-1)*200
 ) select jsonb_build_object('client_id',p_client,'category',p_category,'query',p_query,'page',p_page,
  'source_count',coalesce(cardinality(owners),0),'total',(select count(*)from filtered),
  'rows',coalesce((select jsonb_agg(to_jsonb(rows)order by product_name,sku,expires_at nulls last,batch_id)from rows),'[]'::jsonb)));
end $function$
;

-- Explicitly reviewed identity links. Prices continue to come from current
-- approved seller books; no stock, price amount, login or membership is copied.
create table app_private.shared_stock_price_identity_reviews(
 id uuid primary key default gen_random_uuid(),client_id uuid not null references public.tenants(id),
 actor_id uuid not null references auth.users(id),request_id uuid not null,
 snapshot jsonb not null,reference text not null,result jsonb not null,
 created_at timestamptz not null default clock_timestamp(),unique(actor_id,request_id)
);
create table app_private.shared_stock_price_identity_links(
 review_id uuid not null references app_private.shared_stock_price_identity_reviews(id),
 client_id uuid not null references public.tenants(id),source_owner_id uuid not null references public.tenants(id),
 source_product_id uuid not null references public.products(id),
 seller_code text not null,seller_name text not null,seller_specification text not null,
 source_code text not null,source_name text not null,source_specification text not null,
 primary key(client_id,source_product_id,seller_code,seller_specification)
);
alter table app_private.shared_stock_price_identity_reviews enable row level security;
alter table app_private.shared_stock_price_identity_links enable row level security;
revoke all on app_private.shared_stock_price_identity_reviews,app_private.shared_stock_price_identity_links from public,anon,authenticated,service_role;
create trigger protect_shared_stock_price_identity_reviews before update or delete on app_private.shared_stock_price_identity_reviews
 for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_shared_stock_price_identity_links before update or delete on app_private.shared_stock_price_identity_links
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.require_shared_stock_price_manager(p_client uuid)returns uuid
language plpgsql security invoker set search_path=''as $$
declare actor uuid:=app_private.require_company_quote_actor(p_client);
begin
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.pricing.manage')then
  raise exception 'shared_stock_price_manager_required'using errcode='42501';end if;
 return actor;
end $$;
revoke all on function app_private.require_shared_stock_price_manager(uuid)from public,anon,authenticated,service_role;

create function public.read_shared_stock_price_identity_review(p_client uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_shared_stock_price_manager(p_client);catalog jsonb;items jsonb;
begin
 catalog:=app_private.shared_pos_catalog(p_client);
 with sources as materialized(
  select distinct p.id product_id,p.tenant_id owner_id,p.name,
   source.value->>'source_code' code,source.value->>'specification' specification,
   coalesce(source.value->>'sale_unit_label','') unit_label
  from public.products p join public.product_variants v on v.product_id=p.id and v.tenant_id=p.tenant_id and v.deleted_at is null
  join app_private.fulfillment_selling_price_variants m on m.variant_id=v.id and m.seller_tenant_id=p.tenant_id
  join app_private.fulfillment_selling_price_sellers s on s.seller_tenant_id=m.seller_tenant_id and s.book_id=m.book_id and s.status='active'
  join app_private.fulfillment_selling_price_books b on b.id=s.book_id
  join public.fulfillment_provider_accounts provider on provider.operator_tenant_id=p.tenant_id and provider.status='active'
  cross join lateral(values(b.retail_rows->m.retail_index),(b.wholesale_rows->m.wholesale_index))source(value)
  where p.status='active'and p.deleted_at is null and source.value is not null
   and source.value->>'catalog_status'is distinct from 'removed'
   and app_private.is_fulfillment_provider_manager(actor,provider.id)
   and exists(select 1 from app_private.fulfillment_product_publication_events e where e.owner_tenant_id=p.tenant_id and e.product_id=p.id)
   and exists(select 1 from jsonb_array_elements(catalog->'stock'->'rows')r where r->>'owner_id'=p.tenant_id::text and r->>'product_id'=p.id::text)
 ), seller_rows as(
  select 'retail'::text mode,x.ordinality-1 source_index,x.value source
   from jsonb_array_elements(catalog->'setup'->'retail_rows')with ordinality x(value,ordinality)
  union all select 'tier_2',x.ordinality-1,x.value
   from jsonb_array_elements(catalog->'setup'->'wholesale_rows')with ordinality x(value,ordinality)
 ), candidates as(
  select r.mode,r.source_index,r.source,s.product_id,s.owner_id,s.code source_code,s.name source_name,s.specification source_specification
  from seller_rows r join sources s on r.source->>'name'=s.name and r.source->>'specification'=s.specification
   and coalesce(r.source->>'sale_unit_label','')=s.unit_label and r.source->>'source_code'<>s.code
  where r.source->>'catalog_status'is distinct from 'removed'
   and not exists(select 1 from jsonb_array_elements(catalog->'price_stock_links')l
    where l->>'mode'=r.mode and(l->>'source_index')::integer=r.source_index)
   and exists(select 1 from app_private.fulfillment_selling_price_variants m
    join app_private.fulfillment_selling_price_sellers binding on binding.seller_tenant_id=m.seller_tenant_id and binding.book_id=m.book_id and binding.status='active'
    join public.product_variants v on v.id=m.variant_id and v.tenant_id=p_client and v.deleted_at is null
    join public.products p on p.id=v.product_id and p.tenant_id=p_client and p.deleted_at is null and p.name=r.source->>'name'
    where m.seller_tenant_id=p_client and(case when r.mode='retail'then m.retail_index else m.wholesale_index end)=r.source_index)
 ), unambiguous as(
  select mode,source_index from candidates group by mode,source_index having count(distinct(product_id,owner_id,source_code,source_specification))=1
 )select coalesce(jsonb_agg(jsonb_build_object('mode',c.mode,'source_index',c.source_index,'seller_row',c.source,
  'source_product_id',c.product_id,'source_owner_id',c.owner_id,'source_code',c.source_code,
  'source_name',c.source_name,'source_specification',c.source_specification)order by c.mode,c.source_index),'[]'::jsonb)
 into items from candidates c join unambiguous u using(mode,source_index);
 return jsonb_build_object('actor_id',actor,'client_id',p_client,'book_id',catalog->'setup'->'book_id',
  'binding_version',catalog->'setup'->'binding_version','items',items);
end $$;
revoke all on function public.read_shared_stock_price_identity_review(uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_shared_stock_price_identity_review(uuid)to authenticated;

create function public.approve_shared_stock_price_identities(p_client uuid,p_request uuid,p_expected jsonb,p_reference text,p_reviewed boolean)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_shared_stock_price_manager(p_client);current_review jsonb;payload jsonb;previous jsonb;
 review_id uuid:=gen_random_uuid();reference text:=btrim(p_reference);entry jsonb;result jsonb;
begin
 if p_request is null or p_reviewed is distinct from true or reference is null or length(reference)not between 1 and 120
  or reference~'[[:cntrl:]]'or p_expected is null then raise exception 'shared_stock_price_review_invalid'using errcode='22023';end if;
 payload:=jsonb_build_object('client_id',p_client,'expected',p_expected,'reference',reference);
 previous:=app_private.begin_fulfillment_access_request(actor,p_request,'approve_shared_stock_price_identities',payload);
 if previous is not null then return previous;end if;
 -- Existing seller/source pricing writes use the same lock; amounts cannot
 -- change between the reviewed identity evidence and this approval.
 perform pg_advisory_xact_lock(hashtextextended('company_price_revision',0));
 perform app_private.require_shared_stock_price_manager(p_client);
 current_review:=public.read_shared_stock_price_identity_review(p_client);
 if current_review is distinct from p_expected then raise exception 'shared_stock_price_review_changed'using errcode='40001';end if;
 if jsonb_array_length(current_review->'items')=0 then raise exception 'shared_stock_price_no_links'using errcode='23514';end if;
 result:=jsonb_build_object('review_id',review_id,'client_id',p_client,'actor_id',actor,'request_id',p_request,
  'reviewed_rows',jsonb_array_length(current_review->'items'),'reference',reference);
 insert into app_private.shared_stock_price_identity_reviews(id,client_id,actor_id,request_id,snapshot,reference,result)
 values(review_id,p_client,actor,p_request,current_review,reference,result);
 for entry in select value from jsonb_array_elements(current_review->'items')loop
  insert into app_private.shared_stock_price_identity_links(review_id,client_id,source_owner_id,source_product_id,
   seller_code,seller_name,seller_specification,source_code,source_name,source_specification)
  values(review_id,p_client,(entry->>'source_owner_id')::uuid,(entry->>'source_product_id')::uuid,
   entry->'seller_row'->>'source_code',entry->'seller_row'->>'name',entry->'seller_row'->>'specification',
   entry->>'source_code',entry->>'source_name',entry->>'source_specification')on conflict do nothing;
  if not exists(select 1 from app_private.shared_stock_price_identity_links l where l.client_id=p_client
   and l.source_product_id=(entry->>'source_product_id')::uuid and l.seller_code=entry->'seller_row'->>'source_code'
   and l.seller_specification=entry->'seller_row'->>'specification'
   and (l.source_owner_id,l.seller_name,l.source_code,l.source_name,l.source_specification) is not distinct from
    ((entry->>'source_owner_id')::uuid,entry->'seller_row'->>'name',entry->>'source_code',entry->>'source_name',entry->>'source_specification'))then
   raise exception 'shared_stock_price_identity_conflict'using errcode='23514';end if;
 end loop;
 perform app_private.finish_fulfillment_access_request(actor,p_request,'approve_shared_stock_price_identities',payload,result);
 return result;
end $$;
revoke all on function public.approve_shared_stock_price_identities(uuid,uuid,jsonb,text,boolean)from public,anon,authenticated,service_role;
grant execute on function public.approve_shared_stock_price_identities(uuid,uuid,jsonb,text,boolean)to authenticated;

create function public.read_shared_stock_price_identity_result(p_client uuid,p_request uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_shared_stock_price_manager(p_client);result jsonb;
begin
 select r.result into result from app_private.shared_stock_price_identity_reviews r
 where r.client_id=p_client and r.actor_id=actor and r.request_id=p_request;
 return result;
end $$;
revoke all on function public.read_shared_stock_price_identity_result(uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_shared_stock_price_identity_result(uuid,uuid)to authenticated;

do $guard$begin if md5(replace(pg_get_functiondef('app_private.shared_pos_catalog(uuid)'::regprocedure),E'\r\n',E'\n'))<>'b89bdde66e147eeba10029a11222d15b'then raise exception 'shared_pos_price_identity_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION app_private.shared_pos_catalog(p_client uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
   source.value->>'source_code' source_code,source.value->>'name' source_name,source.value->>'specification' specification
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
  from price_rows r join identities i on (
   (i.source_code=r.source->>'source_code' and i.specification=r.source->>'specification')
   or exists(select 1 from app_private.shared_stock_price_identity_links a
    where a.client_id=p_client and a.source_product_id=i.product_id and a.source_owner_id=i.owner_id
     and a.seller_code=r.source->>'source_code' and a.seller_name=r.source->>'name'
     and a.seller_specification=r.source->>'specification' and a.source_code=i.source_code
     and a.source_name=i.source_name and a.source_specification=i.specification))
  where r.source->>'catalog_status' is distinct from 'removed'
 ), exact as (
  select mode,source_index,min(product_id::text)::uuid product_id,min(owner_id::text)::uuid owner_id,
   min(available_units) available_units
  from matches group by mode,source_index having count(distinct(product_id,owner_id))=1
 )
 select coalesce(jsonb_agg(to_jsonb(exact)order by mode,source_index),'[]'::jsonb) into result from exact;
 return jsonb_build_object('client_id',p_client,'setup',setup,'stock',stock,'price_stock_links',result);
end $function$
;

create function public.read_shared_pos_order(p_client uuid,p_order uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_company_quote_actor(p_client);sale_id uuid;
begin
 select s.id into sale_id from app_private.shared_pos_sales s where s.client_id=p_client and s.order_id=p_order;
 if sale_id is null then return null;end if;
 return jsonb_build_object('invoice',public.read_shared_pos_sale(p_client,sale_id,null),
  'state',public.read_shared_pos_sale_state(p_client,sale_id));
end $$;
revoke all on function public.read_shared_pos_order(uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_shared_pos_order(uuid,uuid)to authenticated;
create function public.list_shared_pos_orders(p_client uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_company_quote_actor(p_client);result jsonb;
begin
 select coalesce(jsonb_agg(public.read_shared_pos_order(p_client,s.order_id)order by s.created_at desc,s.id),'[]'::jsonb)
 into result from(select id,order_id,created_at from app_private.shared_pos_sales where client_id=p_client order by created_at desc,id limit 50)s;
 return result;
end $$;
revoke all on function public.list_shared_pos_orders(uuid)from public,anon,authenticated,service_role;
grant execute on function public.list_shared_pos_orders(uuid)to authenticated;

create function app_private.fulfillment_sale_pack_allowed(p_owner uuid,p_variant uuid)returns boolean
language sql stable security definer set search_path=''as $$
 select coalesce(bool_and(not(source.value?'sale_pack_sizes') or
  (jsonb_typeof(source.value->'sale_pack_sizes')='array'and source.value->'sale_pack_sizes'@>to_jsonb(array[m.pack_count]))),true)
 from app_private.fulfillment_selling_price_variants m
 join app_private.fulfillment_selling_price_sellers s on s.seller_tenant_id=m.seller_tenant_id and s.book_id=m.book_id and s.status='active'
 join app_private.fulfillment_selling_price_books b on b.id=s.book_id
 cross join lateral(values(b.retail_rows->m.retail_index),(b.wholesale_rows->m.wholesale_index))source(value)
 where m.seller_tenant_id=p_owner and m.variant_id=p_variant and source.value is not null
$$;
revoke all on function app_private.fulfillment_sale_pack_allowed(uuid,uuid)from public,anon,authenticated,service_role;
do $guard$begin if md5(replace(pg_get_functiondef('app_private.approved_selling_variant_price(uuid,uuid,text)'::regprocedure),E'\r\n',E'\n'))<>'7372615313f3424c4afd1ff54381202a'then raise exception 'sale_pack_pricing_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION app_private.approved_selling_variant_price(p_seller uuid, p_variant uuid, p_mode text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare binding app_private.fulfillment_selling_price_sellers;link app_private.fulfillment_selling_price_variants;
 book app_private.fulfillment_selling_price_books;source jsonb;pack_key text;amount bigint;cost jsonb;
begin
 if not app_private.fulfillment_sale_pack_allowed(p_seller,p_variant)then return null;end if;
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
do $guard$begin if md5(replace(pg_get_functiondef('app_private.company_buyer_price_evidence(uuid,uuid,text,boolean)'::regprocedure),E'\r\n',E'\n'))<>'f483c30464439579d0ff4828ffa3428e'then raise exception 'sale_pack_pricing_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION app_private.company_buyer_price_evidence(p_owner uuid, p_variant uuid, p_plan text, p_lock boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare route app_private.buyer_company_price_routes;anchor app_private.buyer_pack_price_anchors;identity jsonb;basis jsonb;
 selected jsonb;amount bigint;units integer;cost bigint;matches integer;source_owner uuid;begin
 if not app_private.fulfillment_sale_pack_allowed(p_owner,p_variant)then return null;end if;
 route:=app_private.buyer_company_route(p_owner,p_lock);
 if route.id is null or p_plan is null or p_plan not in('retail','tier_2','top_tier','internal_cost')then return null;end if;
 select * into anchor from app_private.buyer_pack_price_anchors where route_id=route.id and variant_id=p_variant and owner_tenant_id=p_owner;
 if anchor.id is null then return null;end if;
 identity:=app_private.company_buyer_pack_identity(p_owner,p_variant,p_lock);
 if identity is null or identity is distinct from anchor.snapshot then return null;end if;
 if p_lock then
  perform 1 from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_owner for share nowait;
  perform 1 from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_owner and variant_id=p_variant for share nowait;
 end if;
 if not exists(select 1 from app_private.fulfillment_selling_price_sellers b
  join app_private.fulfillment_selling_price_variants v on v.seller_tenant_id=b.seller_tenant_id and v.book_id=b.book_id
  join app_private.fulfillment_selling_price_books bk on bk.id=b.book_id
  where b.seller_tenant_id=p_owner and b.status='active'and b.owner_tenant_id=p_owner and v.variant_id=p_variant
   and v.offer_kind='standard'and v.pack_count=(identity->>'units_per_pack')::integer
   and(bk.wholesale_rows->v.wholesale_index is not null or bk.retail_rows->v.retail_index is not null)
   and coalesce(bk.wholesale_rows->v.wholesale_index->>'catalog_status','active')='active'
   and coalesce(bk.retail_rows->v.retail_index->>'catalog_status','active')='active')then return null;end if;
 units:=(identity->>'units_per_pack')::integer;
 if p_plan='internal_cost'then
  if not app_private.can_read_internal_buyer_cost(p_owner,p_lock)then return null;end if;
  if route.cost_source_snapshot is distinct from app_private.company_buyer_cost_source(p_owner,p_lock)then return null;end if;
  select count(*),jsonb_agg(x)->0 into matches,basis from jsonb_array_elements(route.cost_manifest)x where x->>'product_id'=identity->>'product_id';
  if matches<>1 then return null;end if;
  cost:=(basis->'purchase_basis'->>'purchase_cost_cents')::bigint;
  if cost<1 or (basis->'purchase_basis'->>'purchase_units')::integer<1 then return null;end if;
  -- Round the full physical package once, retaining fractional ampule bases.
  amount:=round(cost::numeric*units/(basis->'purchase_basis'->>'purchase_units')::numeric)::bigint;
  selected:=jsonb_build_object('price_mode',p_plan,'route_id',route.id,'route_version',route.version,
   'product_id',identity->'product_id','pack_count',units,'purchase_basis',basis->'purchase_basis','unit_price_cents',amount);
 else
  if p_lock then
   if p_plan='top_tier'then
    source_owner:=app_private.company_quote_top_tier_source(p_owner);
    if source_owner is null then return null;end if;
    if not pg_try_advisory_xact_lock_shared(hashtextextended('named-price-sheet:'||source_owner::text||':top-tier',0))then
     raise exception 'company_buyer_pricing_busy'using errcode='40001';end if;
   end if;
  end if;
  selected:=app_private.approved_selling_variant_price(p_owner,p_variant,p_plan);
  amount:=(selected->>'unit_price_cents')::bigint;
 end if;
 if selected is null or amount is null or amount not between 1 and 100000000 then return null;end if;
 return jsonb_build_object('anchor_id',anchor.id,'route_id',route.id,'route_version',route.version,'plan',p_plan,'selection',selected,
  'terms',jsonb_build_object('unit_price_cents',amount,'minimum_quantity',1,'quantity_increment',1,'maximum_quantity',100000));
exception when lock_not_available then raise exception 'company_buyer_pricing_busy'using errcode='40001';end$function$
;

do $guard$begin if md5(replace(pg_get_functiondef('public.approve_shared_pos_source_packages(uuid,uuid,text,boolean,jsonb)'::regprocedure),E'\r\n',E'\n'))<>'de5ee7b57734ac7df3b90690f3e019d9'then raise exception 'source_package_policy_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.approve_shared_pos_source_packages(p_account uuid, p_request uuid, p_reference text, p_reviewed boolean, p_expected jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare account public.bulk_buyer_accounts;actor uuid;payload jsonb;prior jsonb;variant record;terms jsonb;
 approved integer:=0;unpriced integer:=0;result jsonb;
begin
 select * into account from public.bulk_buyer_accounts where id=p_account for share nowait;
 if account.id is null or not account.active then raise exception 'shared_pos_source_account_required'using errcode='42501';end if;
 actor:=app_private.lock_customer_access_approval_actor(account.tenant_id);
 perform app_private.buyer_source_target_context(account.tenant_id,account.fulfillment_location_id);
 if p_request is null or p_reviewed is distinct from true or p_reference is null or length(btrim(p_reference))not between 1 and 120 or p_reference~'[[:cntrl:]]'
 then raise exception 'shared_pos_source_business_review_required'using errcode='22023';end if;
 payload:=jsonb_build_object('account',p_account,'reference',p_reference,'reviewed',p_reviewed,'expected',p_expected);
 perform pg_advisory_xact_lock(hashtextextended('shared-pos-source:'||actor::text||':'||p_request::text,0));
 prior:=app_private.begin_fulfillment_access_request(actor,p_request,'approve_shared_pos_source_packages',payload);
 if prior is not null then return prior;end if;
 if p_expected is null or p_expected is distinct from public.read_shared_pos_source_packages(p_account)then
  raise exception 'shared_pos_source_review_changed'using errcode='40001';end if;
 for variant in select distinct v.id from public.product_variants v
  join public.products p on p.id=v.product_id and p.tenant_id=v.tenant_id
  join app_private.fulfillment_variant_packs pack on pack.variant_id=v.id and pack.product_id=p.id and pack.sku=v.sku and not pack.inventory_only
  where v.tenant_id=account.tenant_id and v.status='active'and v.public_visible and v.deleted_at is null and p.status='active'and p.deleted_at is null
   and app_private.fulfillment_sale_pack_allowed(v.tenant_id,v.id)
   and exists(select 1 from public.bulk_buyer_catalog c join public.product_variants offered on offered.id=c.variant_id and offered.tenant_id=c.tenant_id
    where c.account_id=account.id and c.tenant_id=account.tenant_id and c.active and offered.product_id=p.id)
  order by v.id loop
  if approved+unpriced>=1000 then raise exception 'shared_pos_source_package_limit'using errcode='23514';end if;
  begin terms:=app_private.shared_pos_source_package_terms(account,variant.id);
  exception when check_violation then unpriced:=unpriced+1;continue;end;
  insert into app_private.shared_pos_source_package_reviews(account_id,variant_id,owner_id,actor_id,request_id,terms,reference)
  values(account.id,variant.id,account.tenant_id,actor,md5(p_request::text||':'||variant.id::text)::uuid,terms,p_reference);
  approved:=approved+1;
 end loop;
 perform app_private.lock_customer_access_approval_actor(account.tenant_id);
 result:=jsonb_build_object('owner_id',account.tenant_id,'account_id',account.id,'actor_id',actor,'request_id',p_request,
  'approved_packages',approved,'unpriced_packages',unpriced,'prices_changed',false,'stock_changed',false,'access_granted',false,'payments_changed',false);
 return app_private.finish_fulfillment_access_request(actor,p_request,'approve_shared_pos_source_packages',payload,result);
exception when lock_not_available then raise exception 'shared_pos_source_changed'using errcode='40001';
end $function$
;
do $guard$begin if md5(replace(pg_get_functiondef('public.read_shared_pos_source_packages(uuid)'::regprocedure),E'\r\n',E'\n'))<>'51d3c8e0889f982e5cd298349f259d07'then raise exception 'source_package_policy_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.read_shared_pos_source_packages(p_account uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare account public.bulk_buyer_accounts;actor uuid;variant record;terms jsonb;items jsonb:='[]';unpriced integer:=0;
begin
 select *into account from public.bulk_buyer_accounts where id=p_account for share nowait;
 if account.id is null or not account.active then raise exception 'shared_pos_source_account_required'using errcode='42501';end if;
 actor:=app_private.lock_customer_access_approval_actor(account.tenant_id);
 perform app_private.buyer_source_target_context(account.tenant_id,account.fulfillment_location_id);
 for variant in select distinct v.id,p.name from public.product_variants v
  join public.products p on p.id=v.product_id and p.tenant_id=v.tenant_id
  join app_private.fulfillment_variant_packs pack on pack.variant_id=v.id and pack.product_id=p.id and pack.sku=v.sku and not pack.inventory_only
  where v.tenant_id=account.tenant_id and v.status='active'and v.public_visible and v.deleted_at is null and p.status='active'and p.deleted_at is null
   and app_private.fulfillment_sale_pack_allowed(v.tenant_id,v.id)
   and exists(select 1 from public.bulk_buyer_catalog c join public.product_variants offered on offered.id=c.variant_id and offered.tenant_id=c.tenant_id
    where c.account_id=account.id and c.tenant_id=account.tenant_id and c.active and offered.product_id=p.id)
  order by v.id loop
  if jsonb_array_length(items)+unpriced>=1000 then raise exception 'shared_pos_source_package_limit'using errcode='23514';end if;
  begin terms:=app_private.shared_pos_source_package_terms(account,variant.id);
  exception when check_violation then unpriced:=unpriced+1;continue;end;
  items:=items||jsonb_build_array(jsonb_build_object('name',variant.name,'terms',terms));
 end loop;
 return jsonb_build_object('owner_id',account.tenant_id,'account_id',account.id,'account_name',account.name,'actor_id',actor,
  'pricing_tier',account.pricing_tier,'items',items,'unpriced_packages',unpriced);
exception when lock_not_available then raise exception 'shared_pos_source_changed'using errcode='40001';
end $function$
;

do $guard$begin if md5(replace(pg_get_functiondef('public.read_fulfillment_buyer_catalog_review(uuid,uuid,uuid,uuid)'::regprocedure),E'\r\n',E'\n'))<>'7e2e7fa3252d99a4bb1181764c3ef0c5'then raise exception 'buyer_catalog_lot_reader_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.read_fulfillment_buyer_catalog_review(p_owner uuid, p_account uuid, p_variant uuid, p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  'lot',jsonb_build_object('batch_id',p_batch,'lot_number',batch.lot_number,'supplier_lot_number',app_private.fulfillment_effective_supplier_lot(receipt.id),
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
end $function$
;

-- Review existing approved account prices against released warehouse lots.
-- This does not create accounts, memberships, orders, stock or payment records.
create table app_private.fulfillment_buyer_catalog_sync_events(
 id uuid primary key default gen_random_uuid(),owner_id uuid not null references public.tenants(id),
 account_id uuid not null references public.bulk_buyer_accounts(id),actor_id uuid not null references auth.users(id),
 request_id uuid not null,snapshot jsonb not null,result jsonb not null,created_at timestamptz not null default clock_timestamp(),unique(actor_id,request_id)
);
alter table app_private.fulfillment_buyer_catalog_sync_events enable row level security;
revoke all on app_private.fulfillment_buyer_catalog_sync_events from public,anon,authenticated,service_role;
create trigger protect_fulfillment_buyer_catalog_sync_events before update or delete on app_private.fulfillment_buyer_catalog_sync_events
 for each row execute function app_private.reject_fulfillment_immutable_change();
create function public.read_fulfillment_buyer_catalog_sync(p_owner uuid,p_account uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner);account public.bulk_buyer_accounts;
 source record;review jsonb;items jsonb:='[]';blocked jsonb:='[]';
begin
 select * into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for share nowait;
 if account.id is null or not account.active or account.fulfillment_location_id is null then
  raise exception 'buyer_catalog_sync_account_unavailable'using errcode='42501';end if;
 for source in select distinct b.id batch_id,b.variant_id,p.name from public.batches b
  join public.products p on p.id=b.product_id and p.tenant_id=p_owner and p.status='active'and p.public_visible and p.deleted_at is null
  join public.product_variants v on v.id=b.variant_id and v.tenant_id=p_owner and v.status='active'and v.public_visible and v.deleted_at is null
  join app_private.fulfillment_variant_packs pack on pack.variant_id=v.id and not pack.inventory_only
  join public.fulfillment_stock_balances balance on balance.batch_id=b.id and balance.stock_owner_tenant_id=p_owner
   and balance.location_id=account.fulfillment_location_id and balance.quantity_on_hand>0
  where b.tenant_id=p_owner and b.deleted_at is null and b.status='available'and b.quantity_available>0
   and app_private.fulfillment_sale_pack_allowed(p_owner,b.variant_id)
   and b.expires_at>current_date order by b.id
 loop
  begin
   review:=public.read_fulfillment_buyer_catalog_review(p_owner,p_account,source.variant_id,source.batch_id);
   items:=items||jsonb_build_array(review);
  exception when check_violation then
   blocked:=blocked||jsonb_build_array(jsonb_build_object('product_name',source.name,'batch_id',source.batch_id,'variant_id',source.variant_id));
  end;
 end loop;
 perform app_private.require_product_publication_authority(p_owner);
 return jsonb_build_object('owner_id',p_owner,'actor_id',actor,'account_id',account.id,'account_name',account.name,
  'pricing_tier',account.pricing_tier,'items',items,'blocked',blocked);
exception when lock_not_available then raise exception 'buyer_catalog_sync_busy'using errcode='40001';end $$;
revoke all on function public.read_fulfillment_buyer_catalog_sync(uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_catalog_sync(uuid,uuid)to authenticated;
create function public.confirm_fulfillment_buyer_catalog_sync(p_owner uuid,p_account uuid,p_expected jsonb,p_request uuid,p_reference text,p_reviewed boolean)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner);current_review jsonb;payload jsonb;previous jsonb;
 entry jsonb;terms jsonb;saved jsonb;results jsonb:='[]';result jsonb;reference text:=btrim(p_reference);i integer:=0;
begin
 if p_request is null or p_reviewed is distinct from true or p_expected is null or length(p_expected::text)>2000000
  or reference is null or length(reference)not between 1 and 120 or reference~'[[:cntrl:]]'then
  raise exception 'buyer_catalog_sync_review_invalid'using errcode='22023';end if;
 payload:=jsonb_build_object('owner_id',p_owner,'account_id',p_account,'expected',p_expected,'reference',reference);
 previous:=app_private.begin_fulfillment_access_request(actor,p_request,'buyer_catalog_sync',payload);
 if previous is not null then return previous;end if;
 perform 1 from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for update nowait;
 current_review:=public.read_fulfillment_buyer_catalog_sync(p_owner,p_account);
 if current_review is distinct from p_expected then raise exception 'buyer_catalog_sync_changed'using errcode='40001';end if;
 if jsonb_array_length(current_review->'blocked')>0 then raise exception 'buyer_catalog_sync_blocked'using errcode='23514';end if;
 for entry in select value from jsonb_array_elements(current_review->'items')loop
  i:=i+1;terms:=(entry->'pricing'->'approved_pack_terms')-array['price_event_id','pricing_tier'];
  if terms is null or terms='null'::jsonb then raise exception 'buyer_catalog_sync_approved_prices_required'using errcode='23514';end if;
  terms:=terms||jsonb_build_object('price_tiers','[]'::jsonb);
  saved:=public.confirm_fulfillment_buyer_catalog(p_owner,p_account,(entry->'pack'->>'variant_id')::uuid,
   (entry->'lot'->>'batch_id')::uuid,entry,terms,jsonb_build_object('reference',reference,
    'notes','Reviewed current registered package prices and released warehouse lots; no account, stock or payment change.',
    'account_source_checked',true,'pack_lot_checked',true,'prices_checked',true),md5(p_request::text||':'||i::text)::uuid);
  results:=results||jsonb_build_array(jsonb_build_object('catalog_id',saved->'catalog_id','catalog_event_id',saved->'catalog_event_id'));
 end loop;
 result:=jsonb_build_object('owner_id',p_owner,'account_id',p_account,'actor_id',actor,'request_id',p_request,'saved_count',i,'catalog',results,'inventory_changed',false,'payment_changed',false);
 insert into app_private.fulfillment_buyer_catalog_sync_events(owner_id,account_id,actor_id,request_id,snapshot,result)values(p_owner,p_account,actor,p_request,current_review,result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'buyer_catalog_sync',payload,result);
exception when lock_not_available then raise exception 'buyer_catalog_sync_busy'using errcode='40001';end $$;
revoke all on function public.confirm_fulfillment_buyer_catalog_sync(uuid,uuid,jsonb,uuid,text,boolean)from public,anon,authenticated,service_role;
grant execute on function public.confirm_fulfillment_buyer_catalog_sync(uuid,uuid,jsonb,uuid,text,boolean)to authenticated;
create function public.read_fulfillment_buyer_catalog_sync_result(p_owner uuid,p_account uuid,p_request uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner);result jsonb;begin
 select e.result into result from app_private.fulfillment_buyer_catalog_sync_events e where e.owner_id=p_owner and e.account_id=p_account and e.actor_id=actor and e.request_id=p_request;
 return result;end $$;
revoke all on function public.read_fulfillment_buyer_catalog_sync_result(uuid,uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_catalog_sync_result(uuid,uuid,uuid)to authenticated;

commit;