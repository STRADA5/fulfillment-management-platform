-- Restrict source cost disclosure to the supplier's existing authorized managers.
-- No book, selling-price, stock, payment or membership mutation.
begin;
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
   'tier_3',app_private.approved_selling_variant_price(p_seller,link.variant_id,'tier_3'),
   'actual_cost_ten_cents',case when not can_view_costs or link.retail_index is null then null else
    book.cost_references->link.retail_index->'actual_cost_ten_cents' end) order by link.variant_id)
   from app_private.fulfillment_selling_price_variants link where link.seller_tenant_id=p_seller and link.book_id=book.id),'[]'::jsonb),
  'reference_cost_is_sellable',false);
end$function$
;
revoke all on function public.read_approved_pos_prices(uuid) from public,anon,service_role;
grant execute on function public.read_approved_pos_prices(uuid) to authenticated;
commit;
