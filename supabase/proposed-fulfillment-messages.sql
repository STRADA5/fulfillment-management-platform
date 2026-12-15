-- Standalone messaging candidate. Apply separately from the pinned inventory release.
begin;

alter table public.fulfillment_client_relationships
  add constraint fulfillment_relationship_client_key unique (id, client_tenant_id);

create table app_private.fulfillment_messages (
  id bigint generated always as identity primary key,
  client_tenant_id uuid not null references public.tenants(id) on delete restrict,
  relationship_id uuid,
  author_id uuid not null references auth.users(id) on delete restrict,
  author_code text not null,
  author_side text not null check (author_side in ('client', 'provider')),
  request_id uuid not null,
  body text not null check (char_length(body) between 1 and 2000 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default clock_timestamp(),
  unique (author_id, request_id),
  foreign key (relationship_id, client_tenant_id)
    references public.fulfillment_client_relationships(id, client_tenant_id) on delete restrict,
  check (relationship_id is not null or author_side = 'client')
);

create index fulfillment_messages_board_order
  on app_private.fulfillment_messages(client_tenant_id, relationship_id, id desc);

alter table app_private.fulfillment_messages enable row level security;
revoke all on app_private.fulfillment_messages from public, anon, authenticated, service_role;

create function app_private.fulfillment_message_boards()
returns table (tenant_id uuid, tenant_name text, relationship_id uuid, provider_name text, side text)
language sql stable security definer set search_path = ''
as $$
  with actor as materialized (
    select app_private.require_fulfillment_actor() as id
  ), client_boards as (
    select client.id, client.name
    from actor
    join public.fulfillment_client_members member on member.user_id = actor.id and member.status = 'active'
    join public.fulfillment_client_entitlements entitlement
      on entitlement.client_tenant_id = member.client_tenant_id and entitlement.status = 'active'
    join public.tenants client
      on client.id = member.client_tenant_id and client.status = 'active' and client.deleted_at is null
  )
  select c.id, c.name, null::uuid, null::text, 'client'::text
  from client_boards c
  union all
  select client.id, client.name, r.id, operator.name,
    case when c.id is not null then 'client' else 'provider' end
  from actor
  join public.fulfillment_client_relationships r on r.status = 'active'
  join public.fulfillment_client_entitlements entitlement
    on entitlement.client_tenant_id = r.client_tenant_id and entitlement.status = 'active'
  join public.tenants client
    on client.id = r.client_tenant_id and client.status = 'active' and client.deleted_at is null
  join public.fulfillment_provider_accounts p on p.id = r.provider_id and p.status = 'active'
  join public.tenants operator on operator.id = p.operator_tenant_id
    and operator.status = 'active' and operator.deleted_at is null
  join public.fulfillment_provider_services ps
    on ps.provider_id = p.id and ps.service_key = 'fulfillment' and ps.status = 'enabled'
  join public.fulfillment_client_services cs
    on cs.relationship_id = r.id and cs.service_key = 'fulfillment' and cs.status = 'enabled'
  left join client_boards c on c.id = client.id
  left join public.fulfillment_provider_members pm
    on pm.provider_id = p.id and pm.user_id = actor.id and pm.status = 'active'
    and pm.role in ('provider_manager', 'warehouse_staff')
  where c.id is not null or pm.id is not null;
$$;

create function public.list_fulfillment_message_boards()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(b) - 'side'
    order by b.tenant_name, b.tenant_id, b.provider_name nulls first, b.relationship_id), '[]'::jsonb)
  from app_private.fulfillment_message_boards() b;
$$;

create function public.read_fulfillment_messages(p_tenant uuid, p_relationship uuid, p_before bigint)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := app_private.require_fulfillment_actor();
begin
  if not exists (
    select 1 from app_private.fulfillment_message_boards() b
    where b.tenant_id = p_tenant and b.relationship_id is not distinct from p_relationship
  ) then
    raise exception 'fulfillment_message_access_denied' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id::text, 'body', m.body, 'created_at', m.created_at,
      'author_code', m.author_code, 'author_side', m.author_side, 'mine', m.author_id = actor
    ) order by m.id desc)
    from (
      select msg.* from app_private.fulfillment_messages msg
      where msg.client_tenant_id = p_tenant and msg.relationship_id is not distinct from p_relationship
        and (p_before is null or msg.id < p_before)
      order by msg.id desc
      limit 51
    ) m
  ), '[]'::jsonb);
end;
$$;

create function public.post_fulfillment_message(p_tenant uuid, p_relationship uuid, p_request uuid, p_body text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := app_private.require_fulfillment_actor();
  board_side text;
  clean_body text := btrim(p_body, E' \n\r\t');
begin
  select b.side into board_side from app_private.fulfillment_message_boards() b
  where b.tenant_id = p_tenant and b.relationship_id is not distinct from p_relationship;
  if board_side is null then
    raise exception 'fulfillment_message_access_denied' using errcode = '42501';
  end if;
  if p_request is null or clean_body is null or char_length(clean_body) not between 1 and 2000
    or clean_body !~ '[^[:space:]]' then
    raise exception 'invalid_fulfillment_message' using errcode = '22023';
  end if;

  insert into app_private.fulfillment_messages
    (client_tenant_id, relationship_id, author_id, author_code, author_side, request_id, body)
  values (p_tenant, p_relationship, actor, app_private.ensure_fulfillment_user_code(actor),
    board_side, p_request, clean_body)
  on conflict (author_id, request_id) do nothing;

  if not exists (
    select 1 from app_private.fulfillment_messages m
    where m.author_id = actor and m.request_id = p_request and m.client_tenant_id = p_tenant
      and m.relationship_id is not distinct from p_relationship and m.body = clean_body
  ) then
    raise exception 'fulfillment_message_request_conflict' using errcode = '23505';
  end if;
  return p_request;
end;
$$;

revoke all on function app_private.fulfillment_message_boards() from public, anon, authenticated, service_role;
revoke all on function public.list_fulfillment_message_boards(),
  public.read_fulfillment_messages(uuid,uuid,bigint), public.post_fulfillment_message(uuid,uuid,uuid,text)
  from public, anon, authenticated, service_role;
grant execute on function public.list_fulfillment_message_boards(),
  public.read_fulfillment_messages(uuid,uuid,bigint), public.post_fulfillment_message(uuid,uuid,uuid,text)
  to authenticated;

commit;
