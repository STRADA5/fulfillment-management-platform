-- Current canonical pricing/stock/access gates are reused as read-only previews.
-- No client-provided amount, product tax code or exemption becomes tax authority.
begin;
create function app_private.normalize_tax_address(p_value jsonb)returns jsonb
language plpgsql immutable set search_path='' as $$declare result jsonb;begin
 result:=jsonb_build_object('line1',btrim(p_value->>'line1'),'line2',coalesce(nullif(btrim(p_value->>'line2'),''),''),'city',btrim(p_value->>'city'),
 'state',upper(btrim(coalesce(p_value->>'state',p_value->>'region'))),'postal_code',btrim(p_value->>'postal_code'),'country',upper(btrim(coalesce(p_value->>'country',p_value->>'country_code'))));
 if exists(select 1 from jsonb_each(result)e where jsonb_typeof(e.value)<>'string' or length(e.value#>>'{}')>200 or e.value#>>'{}'~'[[:cntrl:]]')
 or coalesce(length(result->>'line1'),0)<1 or coalesce(length(result->>'city'),0)<1 or not app_private.valid_tax_region(result->>'state')
 or result->>'postal_code'!~'^[0-9]{5}(-[0-9]{4})?$' or result->>'country'<>'US' then raise exception 'tax_complete_us_address_required' using errcode='23514';end if;
 return result;
end$$;
revoke all on function app_private.normalize_tax_address(jsonb) from public,anon,authenticated,service_role;
create function app_private.location_tax_address(p_tenant uuid,p_location uuid)returns jsonb
language plpgsql set search_path='' as $$declare location public.fulfillment_locations;address public.fulfillment_location_addresses;begin
 select * into location from public.fulfillment_locations where id=p_location and status='active' for share;
 if location.id is null then raise exception 'tax_origin_unavailable' using errcode='23514';end if;
 perform app_private.validate_fulfillment_stock_location(p_tenant,location.provider_id,location.id);
 select * into address from public.fulfillment_location_addresses where id=location.address_id for share;
 if address.id is null then raise exception 'tax_origin_unavailable' using errcode='23514';end if;
 return app_private.normalize_tax_address(to_jsonb(address));
end$$;
revoke all on function app_private.location_tax_address(uuid,uuid) from public,anon,authenticated,service_role;
create function app_private.buyer_tax_address(p_account public.bulk_buyer_accounts)returns jsonb
language plpgsql set search_path='' as $$declare address public.customer_addresses;begin
 select * into address from public.customer_addresses where id=p_account.address_id and tenant_id=p_account.tenant_id and customer_id=p_account.customer_id and deleted_at is null for share;
 if address.id is null then raise exception 'tax_destination_unavailable' using errcode='23514';end if;
 return app_private.normalize_tax_address(to_jsonb(address));
end$$;
revoke all on function app_private.buyer_tax_address(public.bulk_buyer_accounts) from public,anon,authenticated,service_role;

create function app_private.build_commerce_tax_source(p_actor uuid,p_tenant uuid,p_request uuid,p_kind text,p_scope uuid,p_lines jsonb,p_discount integer,p_shipping integer,p_location uuid,p_destination jsonb,p_context jsonb)returns jsonb
language plpgsql set search_path='' as $$
declare profile jsonb;origin jsonb;destination jsonb;line jsonb;variant public.product_variants;product public.products;settings jsonb;code jsonb;
 lines jsonb:='[]';subtotal bigint:=0;amount bigint;quantity integer;discount_left bigint;remaining bigint;allocated bigint;reference text;
begin
 if app_private.require_fulfillment_actor()<>p_actor or auth.role()<>'authenticated' then raise exception 'tax_actor_required' using errcode='42501';end if;
 if p_request is null or p_scope is null or p_kind not in('pos','supplier','backorder','warehouse') or p_lines is null or jsonb_typeof(p_lines)<>'array'
 or jsonb_array_length(p_lines) not between 1 and 100 or p_discount is null or p_discount<0 or p_shipping is null or p_shipping<0 or p_context is null or jsonb_typeof(p_context)<>'object' then raise exception 'tax_source_invalid' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('tax-profile-tenant:'||p_tenant::text,0));
 profile:=app_private.current_fulfillment_tax_profile(p_tenant);
 if not(profile->>'enabled')::boolean then raise exception 'tax_profile_setup_required' using errcode='23514';end if;
 origin:=app_private.location_tax_address(p_tenant,p_location);
 destination:=case when p_destination is null then origin else app_private.normalize_tax_address(p_destination)end;
 if profile->>'engine'='manual' and not(profile->'manual_regions' ? (destination->>'state'))then raise exception 'tax_manual_destination_review_required' using errcode='23514';end if;
 if profile->>'engine'='stripe_tax' and not exists(select 1 from public.payment_providers where id=(profile->>'stripe_provider_id')::uuid and tenant_id=p_tenant and environment=profile->>'stripe_environment'
 and provider_type in('stripe_direct','stripe_connect') and status='active' and onboarding_status='connected' and health_status='healthy' and deleted_at is null)then raise exception 'tax_stripe_connection_required' using errcode='23514';end if;
 perform 1 from public.products where tenant_id=p_tenant and id in(select (l->>'product_id')::uuid from jsonb_array_elements(p_lines)l)order by id for share;
 for line in select * from jsonb_array_elements(p_lines)loop
  amount:=coalesce((line->>'total_cents')::bigint,(line->>'quantity')::bigint*(line->>'unit_price_cents')::bigint,(line->>'line_total_cents')::bigint);
  if amount is null or amount<0 or subtotal+amount>2000000000 then raise exception 'tax_source_amount_invalid' using errcode='22023';end if;subtotal:=subtotal+amount;
 end loop;
 if p_discount>subtotal or subtotal+p_shipping>2000000000 then raise exception 'tax_source_amount_invalid' using errcode='22023';end if;
 remaining:=subtotal;discount_left:=p_discount;
 for line in select * from jsonb_array_elements(p_lines)l order by l->>'variant_id',l->>'batch_id'loop
  select * into variant from public.product_variants where id=(line->>'variant_id')::uuid and product_id=(line->>'product_id')::uuid and tenant_id=p_tenant and status='active' and deleted_at is null for share;
  select * into product from public.products where id=variant.product_id and tenant_id=p_tenant and status='active' and deleted_at is null;
  if variant.id is null or product.id is null then raise exception 'tax_product_unavailable' using errcode='42501';end if;
  quantity:=(line->>'quantity')::integer;if quantity is null or quantity not between 1 and 1000000 then raise exception 'tax_source_quantity_invalid' using errcode='22023';end if;
  amount:=coalesce((line->>'total_cents')::bigint,quantity::bigint*(line->>'unit_price_cents')::bigint,(line->>'line_total_cents')::bigint);
  allocated:=case when remaining=0 then 0 when amount=remaining then discount_left else discount_left*amount/remaining end;
  discount_left:=discount_left-allocated;remaining:=remaining-amount;
  settings:=app_private.inventory_item_settings(p_tenant,product.id);code:=app_private.current_product_tax_code(p_tenant,product.id);
  if profile->>'engine'='manual' and settings->>'tax_treatment'='review' then raise exception 'tax_product_treatment_required' using errcode='23514';end if;
  if profile->>'engine'='stripe_tax' and code->>'tax_code' is null then raise exception 'tax_product_code_required' using errcode='23514';end if;
  reference:=variant.id::text||case when line->>'batch_id' is null then '' else ':'||(line->>'batch_id')end;
  if exists(select 1 from jsonb_array_elements(lines)l where l->>'reference'=reference)then raise exception 'tax_duplicate_source_line' using errcode='22023';end if;
  lines:=lines||jsonb_build_array(jsonb_build_object('reference',reference,'product_id',product.id,'variant_id',variant.id,'quantity',quantity,'name',product.name||case when lower(variant.name)='default' then '' else ' · '||variant.name end,'sku',variant.sku,
   'amount_cents',amount-allocated,'tax_treatment',settings->'tax_treatment','exemption_reference',settings->'exemption_reference','settings_version',settings->'version','tax_code',code->'tax_code','tax_code_version',code->'version'));
 end loop;
 return jsonb_build_object('schema_version',1,'tenant_id',p_tenant,'actor_id',p_actor,'request_id',p_request,'scope_kind',p_kind,'scope_id',p_scope,'profile',profile,'currency','USD',
 'destination',destination,'origin',origin,'lines',lines,'shipping_cents',p_shipping,'shipping_tax_code','txcd_92010001','commerce_context',p_context);
end$$;
revoke all on function app_private.build_commerce_tax_source(uuid,uuid,uuid,text,uuid,jsonb,integer,integer,uuid,jsonb,jsonb) from public,anon,authenticated,service_role;

do $sources$
declare definition text;start_at integer;end_at integer;needle text;replacement text;begin
 definition:=pg_get_functiondef('public.pos_quote_v4(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid)'::regprocedure);
 if position('FUNCTION public.pos_quote_v4(' in definition)=0 then raise exception 'tax_pos_source_signature_changed';end if;
 definition:=replace(definition,'FUNCTION public.pos_quote_v4(','FUNCTION app_private.prepare_pos_tax_source(');
 start_at:=position('  select * into tenant from public.tenants where id = p_client and deleted_at is null;' in definition);
 end_at:=position('  if p_discount > 0' in definition);
 if start_at=0 or end_at<=start_at then raise exception 'tax_pos_source_setup_changed';end if;
 definition:=substring(definition from 1 for start_at-1)||E'  select * into tenant from public.tenants where id=p_client and status=''active'' and deleted_at is null;\n  if tenant.id is null then raise exception ''tax_business_unavailable'' using errcode=''42501'';end if;\n'||substring(definition from end_at);
 needle:='  taxable integer;';if position(needle in definition)=0 then raise exception 'tax_pos_source_declaration_changed';end if;
 definition:=replace(definition,needle,'  tax_pricing_lines jsonb:=''[]''; '||needle);
 needle:='    subtotal := subtotal + priced_total;';if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then raise exception 'tax_pos_source_prices_changed';end if;
 replacement:=needle||E'\n    tax_pricing_lines:=tax_pricing_lines||jsonb_build_array(jsonb_build_object(''product_id'',variant.product_id,''variant_id'',variant.id,''quantity'',requested.quantity,''total_cents'',priced_total));';
 definition:=replace(definition,needle,replacement);
 start_at:=position('  item_tax_result:=app_private.calculate_inventory_item_tax(' in definition);if start_at=0 then raise exception 'tax_pos_source_calculation_changed';end if;
 definition:=substring(definition from 1 for start_at-1)||$body$  return app_private.build_commerce_tax_source(actor,p_client,p_request,'pos',p_client,tax_pricing_lines,p_discount,0,p_location,
 case when p_method='shipment' then address else null end,jsonb_build_object('register_id',p_register,'location_id',p_location,'method',p_method,'region',p_region,'input_lines',p_lines,'discount',p_discount,'customer',p_customer,'organization_id',p_organization,'organization_version',organization.commercial_version));
end
$function$$body$;
 execute definition;

 definition:=pg_get_functiondef('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)'::regprocedure);
 if position('FUNCTION public.submit_bulk_buyer_order(' in definition)=0 then raise exception 'tax_supplier_source_signature_changed';end if;
 definition:=replace(definition,'FUNCTION public.submit_bulk_buyer_order(','FUNCTION app_private.prepare_supplier_tax_source(');
 start_at:=position('  tax := ((subtotal::bigint * account.tax_basis_points + 5000) / 10000)::integer;' in definition);
 if start_at=0 then raise exception 'tax_supplier_source_calculation_changed';end if;
 definition:=substring(definition from 1 for start_at-1)||$body$  return app_private.build_commerce_tax_source(actor,account.tenant_id,p_request,'supplier',account.id,order_lines,0,account.shipping_cents,source_location.id,app_private.buyer_tax_address(account),
 jsonb_build_object('account_version',account.commercial_version,'source_location_id',source_location.id,'source_provider_id',source_location.provider_id,'portal',portal.slug,'input_lines',p_lines,'notes',note,'pricing_lines',order_lines));
end
$function$$body$;
 execute definition;

 definition:=pg_get_functiondef('app_private.supplier_backorder_review(uuid,jsonb)'::regprocedure);
 needle:='supplier_backorder_review(p_account uuid, p_selection jsonb)';if position(needle in definition)=0 then raise exception 'tax_backorder_source_signature_changed';end if;
 definition:=replace(definition,needle,'prepare_backorder_tax_source(p_account uuid,p_selection jsonb,p_request uuid)');
 start_at:=position(' tax:=round(subtotal::numeric*account.tax_basis_points/10000);' in definition);if start_at=0 then raise exception 'tax_backorder_source_calculation_changed';end if;
 definition:=substring(definition from 1 for start_at-1)||$body$ return app_private.build_commerce_tax_source(app_private.require_customer_portal_actor(),account.tenant_id,p_request,'backorder',account.id,lines,0,account.shipping_cents,account.fulfillment_location_id,app_private.buyer_tax_address(account),
 jsonb_build_object('account_version',account.commercial_version,'selection',p_selection,'pricing_lines',lines,'source_context',app_private.buyer_source_target_context(account.tenant_id,account.fulfillment_location_id)));
end
$function$$body$;
 execute definition;
end $sources$;
revoke all on function app_private.prepare_pos_tax_source(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid),app_private.prepare_supplier_tax_source(uuid,uuid,jsonb,integer,text),app_private.prepare_backorder_tax_source(uuid,jsonb,uuid) from public,anon,authenticated,service_role;
commit;
