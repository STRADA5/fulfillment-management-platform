CREATE OR REPLACE FUNCTION public.set_client_selling_price(p_provider uuid, p_client uuid, p_mode text, p_expected_version integer, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare owner_id uuid;actor uuid;current_row app_private.fulfillment_client_selling_prices;
 binding app_private.fulfillment_selling_price_sellers;payload jsonb;replay jsonb;result jsonb;
begin
 select operator_tenant_id into owner_id from public.fulfillment_provider_accounts where id=p_provider and status='active';
 actor:=app_private.require_pricing_cost_manager(owner_id);
 if p_mode is null or p_mode not in('retail','tier_2','tier_3') or p_expected_version is null or p_expected_version not between 0 and 2147483646 or p_request is null then
  raise exception 'selling_price_assignment_invalid' using errcode='22023';end if;
 perform 1 from public.fulfillment_client_relationships r join public.tenants t on t.id=r.client_tenant_id and t.status='active' and t.deleted_at is null
  where r.provider_id=p_provider and r.client_tenant_id=p_client and r.status in('pending_client_acceptance','active') for share of r,t nowait;
 if not found then raise exception 'selling_price_assignment_denied' using errcode='42501';end if;
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=owner_id and owner_tenant_id=owner_id and status='active' for share nowait;
 if binding.book_id is null then raise exception 'approved_selling_price_book_required' using errcode='23514';end if;
 payload:=jsonb_build_object('provider',p_provider,'client',p_client,'mode',p_mode,'expected_version',p_expected_version,'book_id',binding.book_id);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'set_client_selling_price',payload);
 perform app_private.require_pricing_cost_manager(owner_id);
 if replay is not null then return replay;end if;
 perform pg_advisory_xact_lock(hashtextextended('client_selling_price:'||p_provider::text||':'||p_client::text,0));
 perform app_private.require_pricing_cost_manager(owner_id);
 select * into current_row from app_private.fulfillment_client_selling_prices where provider_id=p_provider and client_tenant_id=p_client for update;
 if coalesce(current_row.version,0)<>p_expected_version then raise exception 'selling_price_assignment_changed' using errcode='40001';end if;
 if current_row.provider_id is null then
  insert into app_private.fulfillment_client_selling_prices(provider_id,client_tenant_id,book_id,price_mode,updated_by)
   values(p_provider,p_client,binding.book_id,p_mode,actor) returning * into current_row;
 else update app_private.fulfillment_client_selling_prices set book_id=binding.book_id,price_mode=p_mode,version=version+1,updated_by=actor,updated_at=clock_timestamp()
  where provider_id=p_provider and client_tenant_id=p_client returning * into current_row;end if;
 result:=jsonb_build_object('provider_id',p_provider,'client_tenant_id',p_client,'price_mode',p_mode,'version',current_row.version,
  'book_id',binding.book_id,'request_id',p_request,'actor_user_id',actor,'access_granted',false);
 insert into app_private.fulfillment_selling_price_events(actor_user_id,request_id,owner_tenant_id,event_kind,payload,result)
 values(actor,p_request,owner_id,'client_price_assigned',payload,result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'set_client_selling_price',payload,result);
exception when lock_not_available then raise exception 'selling_price_assignment_changed' using errcode='40001';
end$function$
;
CREATE OR REPLACE FUNCTION public.create_fulfillment_client_with_prices(p_provider uuid, p_details jsonb, p_mode text, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_fulfillment_actor();owner_id uuid;payload jsonb;replay jsonb;workspace jsonb;prices jsonb;result jsonb;
begin
 select operator_tenant_id into owner_id from public.fulfillment_provider_accounts where id=p_provider and status='active';
 perform app_private.require_pricing_cost_manager(owner_id);
 perform app_private.require_client_onboarding_manager(p_provider);
 if p_mode is null or p_mode not in('retail','tier_2','tier_3') or p_request is null then raise exception 'selling_price_assignment_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('provider',p_provider,'details',p_details,'price_mode',p_mode);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'create_client_with_prices',payload);
 perform app_private.require_pricing_cost_manager(owner_id);
 if replay is not null then return replay;end if;
 workspace:=public.create_fulfillment_client_workspace(p_provider,p_details,(md5(p_request::text||':workspace'))::uuid);
 prices:=public.set_client_selling_price(p_provider,(workspace->>'client_tenant_id')::uuid,p_mode,0,(md5(p_request::text||':supplier-prices'))::uuid);
 result:=jsonb_build_object('workspace',workspace,'supplier_pricing',prices,'request_id',p_request,'actor_user_id',actor,'provider_id',p_provider);
 return app_private.finish_fulfillment_access_request(actor,p_request,'create_client_with_prices',payload,result);
end$function$
;
CREATE OR REPLACE FUNCTION public.read_my_supplier_price_sheet(p_provider uuid, p_client uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_fulfillment_actor();assignment app_private.fulfillment_client_selling_prices;
 book app_private.fulfillment_selling_price_books;
begin
 if not(app_private.has_fulfillment_client_capability(actor,p_client,'client.wholesale.purchase') or
  app_private.has_fulfillment_client_capability(actor,p_client,'client.orders.create')) then
  raise exception 'supplier_price_access_denied' using errcode='42501';end if;
 if not exists(select 1 from public.fulfillment_client_relationships r join public.fulfillment_provider_accounts p on p.id=r.provider_id and p.status='active'
  join public.tenants t on t.id=r.client_tenant_id and t.status='active' and t.deleted_at is null
  where r.provider_id=p_provider and r.client_tenant_id=p_client and r.status='active') then
  raise exception 'supplier_price_access_denied' using errcode='42501';end if;
 select * into assignment from app_private.fulfillment_client_selling_prices where provider_id=p_provider and client_tenant_id=p_client;
 if assignment.book_id is null then raise exception 'supplier_price_assignment_required' using errcode='23514';end if;
 select * into book from app_private.fulfillment_selling_price_books where id=assignment.book_id;
 if not exists(select 1 from public.fulfillment_provider_accounts p
  join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
  join app_private.fulfillment_selling_price_sellers binding on binding.seller_tenant_id=p.operator_tenant_id
   and binding.owner_tenant_id=p.operator_tenant_id and binding.status='active' and binding.book_id=book.id
  where p.id=p_provider and p.operator_tenant_id=book.owner_tenant_id and p.status='active') then
  raise exception 'supplier_price_assignment_changed' using errcode='40001';end if;
 return jsonb_build_object('client_tenant_id',p_client,'price_mode',assignment.price_mode,'version',assignment.version,'currency','USD',
  'rows',coalesce((select jsonb_agg(jsonb_build_object('source_code',row->>'source_code','name',row->>'name','specification',row->>'specification',
   'prices',case when assignment.price_mode='retail' then row->'prices' else row->assignment.price_mode end))
   from jsonb_array_elements(case when assignment.price_mode='retail' then book.retail_rows else book.wholesale_rows end) row where coalesce(row->>'catalog_status','active')<>'removed'),'[]'::jsonb));
end$function$
;