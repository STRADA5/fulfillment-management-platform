-- Per-user read positions; message and financial records remain immutable.
begin;
create table app_private.fulfillment_message_read_positions(actor_user_id uuid not null references auth.users(id) on delete cascade,board_key text not null,tenant_id uuid not null references public.tenants(id),relationship_id uuid,last_read_id bigint not null check(last_read_id>0),read_at timestamptz not null default clock_timestamp(),primary key(actor_user_id,board_key),check(board_key=tenant_id::text||':'||coalesce(relationship_id::text,'team')));
alter table app_private.fulfillment_message_read_positions enable row level security;
revoke all on app_private.fulfillment_message_read_positions from public,anon,authenticated,service_role;
create function public.mark_fulfillment_messages_read(p_tenant uuid,p_relationship uuid,p_message bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor(); latest bigint;
begin
 if not exists(select 1 from app_private.fulfillment_message_boards() b where b.tenant_id=p_tenant and b.relationship_id is not distinct from p_relationship) then raise exception 'message_board_access_denied' using errcode='42501';end if;
 if p_message is null or p_message<=0 or not exists(select 1 from app_private.fulfillment_messages m where m.id=p_message and m.client_tenant_id=p_tenant and m.relationship_id is not distinct from p_relationship) then raise exception 'message_read_position_invalid' using errcode='22023';end if;
 insert into app_private.fulfillment_message_read_positions(actor_user_id,board_key,tenant_id,relationship_id,last_read_id) values(actor,p_tenant::text||':'||coalesce(p_relationship::text,'team'),p_tenant,p_relationship,p_message)
 on conflict(actor_user_id,board_key) do update set last_read_id=greatest(app_private.fulfillment_message_read_positions.last_read_id,excluded.last_read_id),read_at=case when excluded.last_read_id>app_private.fulfillment_message_read_positions.last_read_id then clock_timestamp() else app_private.fulfillment_message_read_positions.read_at end returning last_read_id into latest;
 return jsonb_build_object('tenant_id',p_tenant,'relationship_id',p_relationship,'last_read_id',latest::text);
end$$;
revoke all on function public.mark_fulfillment_messages_read(uuid,uuid,bigint) from public,anon,service_role;
grant execute on function public.mark_fulfillment_messages_read(uuid,uuid,bigint) to authenticated;
create function public.read_fulfillment_message_notifications() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();items jsonb;total bigint;
begin
 with counts as materialized (
  select b.tenant_id,b.tenant_name,b.relationship_id,b.provider_name,count(m.id)::integer as unread_count from app_private.fulfillment_message_boards() b
  left join app_private.fulfillment_message_read_positions p on p.actor_user_id=actor and p.board_key=b.tenant_id::text||':'||coalesce(b.relationship_id::text,'team')
  left join app_private.fulfillment_messages m on m.client_tenant_id=b.tenant_id and m.relationship_id is not distinct from b.relationship_id and m.id>coalesce(p.last_read_id,0) and m.author_id<>actor
  group by b.tenant_id,b.tenant_name,b.relationship_id,b.provider_name
 ),top_boards as(select * from counts where unread_count>0 order by unread_count desc,tenant_name,relationship_id nulls first limit 50)
 select (select coalesce(sum(unread_count),0) from counts),(select coalesce(jsonb_agg(to_jsonb(b) order by unread_count desc,tenant_name,relationship_id nulls first),'[]'::jsonb) from top_boards b) into total,items;
 return jsonb_build_object('total',least(total,2147483647)::integer,'boards',items);
end$$;
revoke all on function public.read_fulfillment_message_notifications() from public,anon,service_role;
grant execute on function public.read_fulfillment_message_notifications() to authenticated;
commit;
