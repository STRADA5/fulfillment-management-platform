-- LOCAL ONLY. Separate exact hosted approval, backup/restore and ACL review.
-- Positive committed-request discovery, never a negative/in-flight verdict.
begin;
create index fulfillment_buyer_catalog_actor_history_idx
 on app_private.fulfillment_buyer_catalog_events(owner_tenant_id,actor_user_id,created_at desc,id desc);

create function app_private.buyer_catalog_request_bound(e app_private.fulfillment_buyer_catalog_events)
returns boolean language sql stable set search_path='' as $$
 select e.result->>'status' in ('buyer_catalog_saved','buyer_catalog_withdrawn')
  and exists(select 1 from public.fulfillment_access_request_receipts r
   where r.actor_user_id=e.actor_user_id and r.request_id=e.request_id
   and r.action=case when e.result->>'status'='buyer_catalog_withdrawn' then 'withdraw_buyer_catalog' else 'confirm_buyer_catalog' end
   and r.payload=jsonb_build_object('owner_tenant_id',e.owner_tenant_id,'account_id',e.account_id,
    'variant_id',e.variant_id,'batch_id',e.batch_id,'snapshot',e.snapshot,'terms',e.terms,'review',e.review)
   and r.result=e.result)
  and exists(select 1 from public.bulk_buyer_audit a where a.id=e.audit_id and a.tenant_id=e.owner_tenant_id
   and a.actor_id=e.actor_user_id and a.action='catalog' and a.subject_id=e.catalog_id and a.created_at=e.created_at)
$$;
revoke all on function app_private.buyer_catalog_request_bound(app_private.fulfillment_buyer_catalog_events) from public,anon,authenticated,service_role;

create function public.list_fulfillment_buyer_catalog_requests(p_owner uuid,p_before_at timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner);items jsonb;more boolean;last_item jsonb;
begin
 if p_owner is null or (p_before_at is null)<>(p_before_id is null) or
  (p_before_at is not null and (not isfinite(p_before_at) or p_before_at<'0001-01-01T00:00:00Z'::timestamptz or p_before_at>='10000-01-01T00:00:00Z'::timestamptz)) then
  raise exception 'fulfillment_catalog_recovery_input_invalid' using errcode='22023';end if;
 with candidates as materialized (
  select e.* from app_private.fulfillment_buyer_catalog_events e
  where e.owner_tenant_id=p_owner and e.actor_user_id=actor
   and (p_before_at is null or (e.created_at,e.id)<(p_before_at,p_before_id))
   and app_private.buyer_catalog_request_bound(e)
  order by e.created_at desc,e.id desc limit 51
 ),page as (select * from candidates order by created_at desc,id desc limit 50)
 select coalesce((select jsonb_agg(jsonb_build_object('event_id',id,'request_id',request_id,'catalog_id',catalog_id,
   'catalog_version',catalog_version,'account_id',account_id,'variant_id',variant_id,'batch_id',batch_id,
   'operation',result->>'operation','recorded_at',to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   'reference',review->>'reference','account_name',snapshot->'account'->>'name','product_name',snapshot->'product'->>'name',
   'sku',snapshot->'pack'->>'sku','units_per_pack',snapshot->'pack'->'units_per_pack','lot_number',snapshot->'lot'->>'lot_number')
   order by created_at desc,id desc) from page),'[]'::jsonb),(select count(*)>50 from candidates)
 into items,more;
 last_item:=items->-1;
 perform app_private.require_product_publication_authority(p_owner);
 return jsonb_build_object('owner_tenant_id',p_owner,'actor_user_id',actor,'read_only',true,'inventory_changed',false,'catalog_changed',false,
  'items',items,'next_cursor',case when more then jsonb_build_object('recorded_at',last_item->>'recorded_at','event_id',last_item->>'event_id') else null end);
end $$;
revoke all on function public.list_fulfillment_buyer_catalog_requests(uuid,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_fulfillment_buyer_catalog_requests(uuid,timestamptz,uuid) to authenticated;

create function public.read_fulfillment_buyer_catalog_request(p_owner uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner);event jsonb;
begin
 if p_owner is null or p_request is null then raise exception 'fulfillment_catalog_recovery_input_invalid' using errcode='22023';end if;
 select to_jsonb(e) into event from app_private.fulfillment_buyer_catalog_events e
 where e.owner_tenant_id=p_owner and e.actor_user_id=actor and e.request_id=p_request
  and app_private.buyer_catalog_request_bound(e);
 perform app_private.require_product_publication_authority(p_owner);
 -- NULL is only no matching committed event visible to this read. In-flight
 -- requests may commit later. Never acquire/replay the mutation request lock.
 return jsonb_build_object('owner_tenant_id',p_owner,'actor_user_id',actor,'request_id',p_request,
  'read_only',true,'inventory_changed',false,'catalog_changed',false,'event',event);
end $$;
revoke all on function public.read_fulfillment_buyer_catalog_request(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_catalog_request(uuid,uuid) to authenticated;
commit;
