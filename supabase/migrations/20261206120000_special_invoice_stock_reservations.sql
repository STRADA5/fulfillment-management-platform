-- Special invoices reserve approved warehouse stock atomically.
-- The invoice remains unpaid and immutable; this adds a stock hold, not a
-- payment, customer acceptance, ownership transfer, or automatic email.
begin;

create table if not exists app_private.fulfillment_special_invoice_holds(
  invoice_id uuid not null references app_private.fulfillment_special_invoices(id) on delete restrict,
  hold_id uuid not null unique references app_private.shared_stock_assembly_holds(id) on delete restrict,
  owner_tenant_id uuid not null references public.tenants(id),
  product_id uuid not null references public.products(id),
  requested_units bigint not null check(requested_units>0),
  created_at timestamptz not null default clock_timestamp(),
  primary key(invoice_id,hold_id)
);
alter table app_private.fulfillment_special_invoice_holds enable row level security;
revoke all on app_private.fulfillment_special_invoice_holds from public,anon,authenticated,service_role;

create or replace function app_private.special_invoice_document(p_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $f$
 select jsonb_build_object(
   'invoice_id',i.id,'tenant_id',i.tenant_id,'actor_user_id',i.issued_by,'request_id',i.request_id,
   'invoice_number',i.invoice_number,'issued_at',i.issued_at,'generation_source','staff_special',
   'payment_status','unpaid','payment_ready',false,'tax_status','requires_review',
   'stock_reserved',exists(select 1 from app_private.fulfillment_special_invoice_holds h where h.invoice_id=i.id),
   'stock_holds',coalesce((select jsonb_agg(jsonb_build_object(
      'hold_id',h.hold_id,'owner_tenant_id',h.owner_tenant_id,'product_id',h.product_id,
      'requested_units',h.requested_units,
      'status',case when exists(select 1 from app_private.shared_stock_assembly_releases r where r.hold_id=h.hold_id)
        then 'released_untouched'
        when exists(select 1 from app_private.shared_stock_assembly_completions c where c.hold_id=h.hold_id)
        then 'awaiting_quality_review' else 'awaiting_assembly' end
   ) order by h.created_at,h.hold_id) from app_private.fulfillment_special_invoice_holds h where h.invoice_id=i.id),'[]'::jsonb),
   'payments_changed',false,'promotion',i.promotion,'request_input',i.request_input,'quote',i.snapshot,
   'subtotal_cents',(i.snapshot->>'subtotal_cents')::integer,'discount_cents',(i.snapshot->>'discount_cents')::integer,
   'shipping_cents',coalesce((i.snapshot->>'shipping_cents')::integer,0),'total_cents',(i.snapshot->>'total_cents')::integer,
   'category_tax_rates',i.category_tax_rates
 )
 from app_private.fulfillment_special_invoices i where i.id=p_id;
$f$;
revoke all on function app_private.special_invoice_document(uuid) from public,anon,authenticated,service_role;

create or replace function app_private.reserve_special_invoice_stock(p_invoice uuid) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare
  invoice app_private.fulfillment_special_invoices;
  input jsonb;
  data jsonb;
  mode text;
  catalog jsonb;
  line jsonb;
  link jsonb;
  link_count integer;
  group_row record;
  source_context jsonb;
  source_location uuid;
  source_locations integer;
  held jsonb;
  hold_id uuid;
  reserved jsonb;
begin
  select * into invoice from app_private.fulfillment_special_invoices where id=p_invoice for update;
  if invoice.id is null then raise exception 'special_invoice_unavailable' using errcode='42501'; end if;
  perform app_private.require_company_quote_actor(invoice.tenant_id);
  if exists(select 1 from app_private.fulfillment_special_invoice_holds where invoice_id=p_invoice) then
    select coalesce(jsonb_agg(jsonb_build_object('hold_id',hold_id,'owner_tenant_id',owner_tenant_id,
      'product_id',product_id,'requested_units',requested_units) order by created_at,hold_id),'[]'::jsonb)
      into reserved from app_private.fulfillment_special_invoice_holds where invoice_id=p_invoice;
    return reserved;
  end if;

  input:=invoice.request_input;
  data:=input->'data';
  mode:=input->>'mode';
  if (input->>'tenant')::uuid is distinct from invoice.tenant_id or input->>'request' is distinct from invoice.request_id::text
    or input->>'book' is null or input->>'version' is null or mode not in('retail','tier_2','top_tier') then
    raise exception 'special_invoice_request_invalid' using errcode='23514';
  end if;

  catalog:=app_private.shared_pos_catalog(invoice.tenant_id);
  if catalog->'setup'->>'book_id' is distinct from input->>'book'
    or (catalog->'setup'->>'binding_version')::integer is distinct from (input->>'version')::integer then
    raise exception 'special_invoice_prices_changed' using errcode='40001';
  end if;

  -- Every invoice line must resolve to one exact published product identity.
  for line in select value from jsonb_array_elements(data->'lines') loop
    select count(*),min(value::text)::jsonb into link_count,link
    from jsonb_array_elements(catalog->'price_stock_links')
    where value->>'mode'=mode and (value->>'source_index')::integer=(line->>'source_index')::integer;
    if link_count<>1 then raise exception 'special_invoice_inventory_identity_required' using errcode='23514'; end if;
  end loop;

  for group_row in
    with requested as(
      select (line->>'source_index')::integer source_index,(line->>'units_per_pack')::integer units_per_pack,
        (line->>'quantity')::integer quantity
      from jsonb_array_elements(data->'lines') line
    ), mapped as(
      select (link.value->>'owner_id')::uuid owner_id,(link.value->>'product_id')::uuid product_id,
        requested.units_per_pack,requested.quantity
      from requested
      join lateral jsonb_array_elements(catalog->'price_stock_links') link(value) on
        link.value->>'mode'=mode and (link.value->>'source_index')::integer=requested.source_index
    )
    select owner_id,product_id,
      jsonb_object_agg(units_per_pack::text,to_jsonb(quantity)) targets
    from mapped group by owner_id,product_id order by owner_id,product_id
  loop
    select count(*),min(l.id::text)::uuid into source_locations,source_location
    from public.fulfillment_locations l
    join public.fulfillment_provider_accounts provider
      on provider.id=l.provider_id and provider.operator_tenant_id=group_row.owner_id and provider.status='active'
    where l.status='active'
      and exists(select 1 from public.fulfillment_stock_balances balance
        where balance.location_id=l.id and balance.stock_owner_tenant_id=group_row.owner_id
          and balance.custodian_provider_id=provider.id and balance.quantity_on_hand>0);
    if source_locations<>1 then raise exception 'special_invoice_source_selection_required' using errcode='23514'; end if;
    source_context:=app_private.buyer_source_target_context(group_row.owner_id,source_location);
    held:=app_private.stage_shared_stock_assembly_hold(
      group_row.owner_id,(source_context->>'provider_id')::uuid,source_location,
      group_row.product_id,group_row.targets,gen_random_uuid(),null);
    hold_id:=(held->>'hold_id')::uuid;
    insert into app_private.fulfillment_special_invoice_holds(invoice_id,hold_id,owner_tenant_id,product_id,requested_units)
      values(p_invoice,hold_id,group_row.owner_id,group_row.product_id,(held->>'requested_units')::bigint);
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('hold_id',hold_id,'owner_tenant_id',owner_tenant_id,
    'product_id',product_id,'requested_units',requested_units) order by created_at,hold_id),'[]'::jsonb)
    into reserved from app_private.fulfillment_special_invoice_holds where invoice_id=p_invoice;
  if jsonb_array_length(reserved)=0 then raise exception 'special_invoice_stock_required' using errcode='23514'; end if;
  return reserved;
end$f$;
revoke all on function app_private.reserve_special_invoice_stock(uuid) from public,anon,authenticated,service_role;

create or replace function public.issue_fulfillment_special_invoice_with_stock(
  p_tenant uuid,p_book uuid,p_version integer,p_mode text,p_request uuid,p_data jsonb
) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare document jsonb; invoice_id uuid;
begin
  document:=public.issue_fulfillment_special_invoice(p_tenant,p_book,p_version,p_mode,p_request,p_data);
  invoice_id:=(document->>'invoice_id')::uuid;
  perform app_private.reserve_special_invoice_stock(invoice_id);
  return app_private.special_invoice_document(invoice_id);
end$f$;
revoke all on function public.issue_fulfillment_special_invoice_with_stock(uuid,uuid,integer,text,uuid,jsonb) from public,anon,service_role;
grant execute on function public.issue_fulfillment_special_invoice_with_stock(uuid,uuid,integer,text,uuid,jsonb) to authenticated;

commit;
