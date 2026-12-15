-- Standalone candidate: branded, immutable order invoices. No payment or stock writes.
begin;
create table app_private.fulfillment_order_invoices (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id) on delete restrict,
 order_id uuid not null references public.orders(id) on delete restrict,
 invoice_number text not null,
 issued_by uuid not null references auth.users(id) on delete restrict,
 request_id uuid not null,
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 issued_at timestamptz not null default clock_timestamp(),
 unique(tenant_id,order_id), unique(tenant_id,invoice_number), unique(issued_by,request_id)
);
alter table app_private.fulfillment_order_invoices enable row level security;
revoke all on app_private.fulfillment_order_invoices from public,anon,authenticated,service_role;
create trigger immutable_order_invoice before update or delete on app_private.fulfillment_order_invoices
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.require_order_invoice_actor(p_tenant uuid,p_issue boolean default false) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();begin
 -- Workspace/provider visibility alone never exposes client financial documents.
 if not (app_private.has_fulfillment_client_capability(actor,p_tenant,case when p_issue then 'client.orders.create' else 'client.orders.read' end)
   or app_private.is_direct_tenant_owner(actor,p_tenant)) then
  raise exception 'client_invoice_access_required' using errcode='42501';
 end if;
 return actor;
end$$;
revoke all on function app_private.require_order_invoice_actor(uuid,boolean) from public,anon,authenticated,service_role;

create function app_private.order_invoice_source(p_tenant uuid,p_order uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare o public.orders; t public.tenants; b app_private.client_brand_profiles; lines jsonb; subtotal bigint;brand jsonb;begin
 perform app_private.require_order_invoice_actor(p_tenant);
 select * into o from public.orders where id=p_order and tenant_id=p_tenant and deleted_at is null;
 if o.id is null then raise exception 'invoice_order_unavailable' using errcode='42501';end if;
 select * into t from public.tenants where id=p_tenant and status='active' and deleted_at is null;
 select * into b from app_private.client_brand_profiles where tenant_id=p_tenant;
 select jsonb_agg(jsonb_build_object('id',i.id,'name',i.product_name,'sku',i.sku,'quantity',i.quantity,
   'unit_price_cents',i.unit_price_cents,'total_cents',i.total_cents) order by i.created_at,i.id),sum(i.total_cents)
 into lines,subtotal from public.order_items i where i.order_id=o.id and i.tenant_id=p_tenant;
 if t.id is null or o.currency<>'USD' or lines is null or jsonb_array_length(lines)>1000
   or subtotal<>o.subtotal_cents or o.total_cents::bigint<>o.subtotal_cents::bigint-o.discount_cents+o.shipping_cents+o.tax_cents
   or o.discount_cents>o.subtotal_cents or exists(select 1 from public.order_items i where i.order_id=o.id and
      (i.tenant_id<>p_tenant or i.total_cents::bigint<>i.quantity::bigint*i.unit_price_cents)) then
  raise exception 'invoice_totals_require_review' using errcode='23514';
 end if;
 brand:=jsonb_build_object('company_name',t.name,'contact_email',t.support_email,'phone',coalesce(t.branding->>'phone',''),
   'address',coalesce(t.branding->'address','{}'::jsonb),'accent_color','#22d3ee')||coalesce(b.details,'{}'::jsonb);
 brand:=jsonb_set(brand,'{address}',jsonb_build_object('line1','','line2','','city','','region','','postal_code','','country','')||coalesce(brand->'address','{}'::jsonb));
 return jsonb_build_object('schema_version',1,'tenant_id',p_tenant,'order_id',o.id,'order_number',o.order_number,
  'order_created_at',o.created_at,'order_updated_at',o.updated_at,'currency',o.currency,
  'brand_version',coalesce(b.version,0),'logo_id',b.logo_id,
  'brand',brand,
  'customer_name',coalesce(nullif(o.shipping_address->>'name',''),(select concat_ws(' ',c.first_name,c.last_name) from public.customers c where c.id=o.customer_id and c.tenant_id=p_tenant),''),
  'customer_email',coalesce(o.email,''),'customer_phone',coalesce(o.phone,''),'shipping_address',o.shipping_address,
  'lines',lines,'subtotal_cents',o.subtotal_cents,'discount_cents',o.discount_cents,'shipping_cents',o.shipping_cents,'tax_cents',o.tax_cents,'total_cents',o.total_cents);
end$$;
revoke all on function app_private.order_invoice_source(uuid,uuid) from public,anon,authenticated,service_role;

create function public.read_fulfillment_order_invoice(p_tenant uuid,p_order uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare i app_private.fulfillment_order_invoices; o public.orders;begin
 perform app_private.require_order_invoice_actor(p_tenant);
 select * into o from public.orders where id=p_order and tenant_id=p_tenant and deleted_at is null;
 if o.id is null then raise exception 'invoice_order_unavailable' using errcode='42501';end if;
 select * into i from app_private.fulfillment_order_invoices where tenant_id=p_tenant and order_id=p_order;
 return jsonb_build_object('state',case when i.id is null then 'preview' else 'issued' end,'tenant_id',p_tenant,'order_id',p_order,
  'invoice_id',i.id,'invoice_number',i.invoice_number,'issued_at',i.issued_at,
  'source',coalesce(i.snapshot,app_private.order_invoice_source(p_tenant,p_order)),
  'payment_status',o.payment_status,'order_status',o.status,
  'can_issue',app_private.has_fulfillment_client_capability(app_private.require_fulfillment_actor(),p_tenant,'client.orders.create')
    or app_private.is_direct_tenant_owner(app_private.require_fulfillment_actor(),p_tenant));
end$$;

create function public.issue_fulfillment_order_invoice(p_tenant uuid,p_order uuid,p_expected jsonb,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_order_invoice_actor(p_tenant,true);i app_private.fulfillment_order_invoices;
 o public.orders;source jsonb;begin
 if p_request is null or p_expected is null or pg_column_size(p_expected)>2097152 then raise exception 'invoice_review_required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('order-invoice-request:'||actor::text||':'||p_request::text,0));
 select * into i from app_private.fulfillment_order_invoices where issued_by=actor and request_id=p_request;
 if i.id is not null then
  if i.tenant_id<>p_tenant or i.order_id<>p_order or i.snapshot<>p_expected then raise exception 'invoice_request_conflict' using errcode='23505';end if;
  return public.read_fulfillment_order_invoice(p_tenant,p_order);
 end if;
 -- Serialize issue and financial edits. Child and branding rows are also locked.
 select * into o from public.orders where id=p_order and tenant_id=p_tenant and deleted_at is null for update;
 if o.id is null then raise exception 'invoice_order_unavailable' using errcode='42501';end if;
 perform 1 from public.tenants where id=p_tenant for share;
 perform 1 from public.fulfillment_client_entitlements where client_tenant_id=p_tenant for share;
 perform 1 from public.fulfillment_client_members where client_tenant_id=p_tenant and user_id=actor for share;
 perform 1 from public.tenant_members where tenant_id=p_tenant and user_id=actor for share;
 perform 1 from public.platform_members where user_id=actor for share;
 perform app_private.require_order_invoice_actor(p_tenant,true);
 perform 1 from app_private.client_brand_profiles where tenant_id=p_tenant for share;
 perform 1 from public.order_items where order_id=p_order for share;
 select * into i from app_private.fulfillment_order_invoices where tenant_id=p_tenant and order_id=p_order;
 if i.id is not null then
  if i.snapshot<>p_expected then raise exception 'invoice_already_issued' using errcode='40001';end if;
  return public.read_fulfillment_order_invoice(p_tenant,p_order);
 end if;
 if o.status in('cancelled','refunded') then raise exception 'invoice_order_closed' using errcode='23514';end if;
 source:=app_private.order_invoice_source(p_tenant,p_order);
 if source<>p_expected then raise exception 'invoice_preview_changed' using errcode='40001';end if;
 insert into app_private.fulfillment_order_invoices(tenant_id,order_id,invoice_number,issued_by,request_id,snapshot)
 values(p_tenant,p_order,'INV-'||o.order_number,actor,p_request,source) returning * into i;
 insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id)
 values(p_tenant,actor,'order_invoice_issued',i.id);
 return public.read_fulfillment_order_invoice(p_tenant,p_order);
end$$;
revoke all on function public.read_fulfillment_order_invoice(uuid,uuid),public.issue_fulfillment_order_invoice(uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_order_invoice(uuid,uuid),public.issue_fulfillment_order_invoice(uuid,uuid,jsonb,uuid) to authenticated;
commit;
