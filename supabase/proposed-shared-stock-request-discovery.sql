begin;

create function app_shared_stock_api.requests(p_account uuid, p_owner uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid;
  account public.bulk_buyer_accounts;
  candidate record;
  work jsonb;
  items jsonb := '[]';
  phase text;
begin
  if p_account is not null then
    if p_owner is not null then raise exception 'invalid request scope' using errcode='22023'; end if;
    actor := app_private.require_customer_portal_actor();
    select * into account from public.bulk_buyer_accounts where id=p_account;
    perform app_private.require_buyer_account_access(account);
    select coalesce(jsonb_agg(to_jsonb(item) order by item.closed, item.created_at desc, item.request_id desc), '[]') into items
    from (
      select r.request_id, r.created_at, r.review->'total_cents' as total_cents,
        o.order_number, coalesce(o.status::text='cancelled',false) as closed
      from app_private.shared_stock_checkout_requests r
      left join public.bulk_buyer_orders b on b.account_id=r.account_id and b.request_id=r.request_id and b.requested_by=actor
      left join public.orders o on o.id=b.order_id
      where r.account_id=p_account and r.actor_id=actor
      order by closed, r.created_at desc, r.request_id desc limit 30
    ) item;
  else
    actor := app_private.require_fulfillment_actor();
    for candidate in
      select h.id as hold_id, h.owner_id, r.account_id, r.request_id,
        p.name as product, l.name as location, q.hold_id is not null as inspected
      from app_private.shared_stock_checkout_request_holds r
      join app_private.shared_stock_assembly_holds h on h.id=r.hold_id
      join public.products p on p.id=h.product_id
      join public.fulfillment_locations l on l.id=h.location_id
      left join app_private.shared_stock_assembly_quality_reviews q on q.hold_id=h.id
      where (p_owner is null or h.owner_id=p_owner)
        and not exists(select 1 from public.bulk_buyer_orders b where b.account_id=r.account_id and b.request_id=r.request_id)
        and ((q.hold_id is not null and app_private.has_fulfillment_client_capability(actor,h.owner_id,'client.pricing.manage'))
          or (q.hold_id is null and app_private.can_work_fulfillment_location(actor,h.location_id,array['manager','viewer'])))
      order by h.created_at desc, h.id desc
    loop
      begin
        work := app_shared_stock_api.staff(candidate.owner_id,candidate.account_id,candidate.request_id,
          case when candidate.inspected then null else candidate.hold_id end,
          case when candidate.inspected then 'assignment' else 'work' end,null,null);
      exception when insufficient_privilege or check_violation then
        continue;
      end;
      phase := work->>'phase';
      if phase in ('assemble','inspect','assign') then
        items := items || jsonb_build_array(to_jsonb(candidate) || jsonb_build_object('phase',phase));
        exit when jsonb_array_length(items)>=30;
      end if;
    end loop;
  end if;
  return jsonb_build_object('actor_id',actor,'account_id',p_account,'owner_id',p_owner,'items',items);
end $$;

revoke all on function app_shared_stock_api.requests(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function app_shared_stock_api.requests(uuid,uuid) to authenticated;

create function public.list_shared_stock_requests(p_account uuid,p_owner uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select app_shared_stock_api.requests(p_account,p_owner);
$$;
revoke all on function public.list_shared_stock_requests(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_shared_stock_requests(uuid,uuid) to authenticated;

commit;
