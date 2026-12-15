begin;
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
commit;
