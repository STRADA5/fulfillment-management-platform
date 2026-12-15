-- Preserve issued invoices; only new source snapshots gain the selected selling tier.
begin;
CREATE OR REPLACE FUNCTION app_private.order_invoice_source(p_tenant uuid, p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 return jsonb_build_object('schema_version',1,'selling_price_mode',(select e.price_mode from public.pos_sales s join app_private.fulfillment_approved_pos_quotes e on e.quote_id=s.quote_id where s.order_id=o.id and s.client_tenant_id=p_tenant),'tenant_id',p_tenant,'order_id',o.id,'order_number',o.order_number,
  'order_created_at',o.created_at,'order_updated_at',o.updated_at,'currency',o.currency,
  'brand_version',coalesce(b.version,0),'logo_id',b.logo_id,
  'brand',brand,
  'customer_name',coalesce(nullif(o.shipping_address->>'name',''),(select concat_ws(' ',c.first_name,c.last_name) from public.customers c where c.id=o.customer_id and c.tenant_id=p_tenant),''),
  'customer_email',coalesce(o.email,''),'customer_phone',coalesce(o.phone,''),'shipping_address',o.shipping_address,
  'lines',lines,'subtotal_cents',o.subtotal_cents,'discount_cents',o.discount_cents,'shipping_cents',o.shipping_cents,'tax_cents',o.tax_cents,'total_cents',o.total_cents);
end$function$;
commit;

