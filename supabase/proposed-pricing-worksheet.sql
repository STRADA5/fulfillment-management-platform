-- Pricing worksheet only. No stock, checkout prices, identity grants or payments.
-- Source imports are separately approved administrative data operations.
begin;
create table app_private.fulfillment_pricing_workbooks(
 owner_tenant_id uuid primary key references public.tenants(id),
 approved_wholesale jsonb not null check(jsonb_typeof(approved_wholesale)='array' and jsonb_array_length(approved_wholesale)<=1000),
 preserved_source_prices jsonb not null default '[]' check(jsonb_typeof(preserved_source_prices)='array' and jsonb_array_length(preserved_source_prices)<=1000),
 approved_source_sha256 text not null check(approved_source_sha256 ~ '^[a-f0-9]{64}$'),
 cost_source_sha256 text not null check(cost_source_sha256 ~ '^[a-f0-9]{64}$'),
 approval_reference text not null check(length(approval_reference) between 1 and 300),
 approved_by uuid not null references auth.users(id),created_at timestamptz not null default now()
);
create table app_private.fulfillment_pricing_sheet_shares(
 owner_tenant_id uuid references app_private.fulfillment_pricing_workbooks(owner_tenant_id),
 reader_tenant_id uuid references public.tenants(id),
 approval_reference text not null,created_at timestamptz not null default now(),
 primary key(owner_tenant_id,reader_tenant_id),check(owner_tenant_id<>reader_tenant_id)
);
create table app_private.fulfillment_pricing_cost_rows(
 id uuid primary key,owner_tenant_id uuid not null references app_private.fulfillment_pricing_workbooks(owner_tenant_id),
 source_code text not null check(length(source_code) between 1 and 80 and source_code=btrim(source_code) and source_code !~ '[[:cntrl:]]'),
 name text not null check(length(name) between 1 and 200 and name=btrim(name) and name !~ '[[:cntrl:]]'),
 specification text not null check(length(specification) between 1 and 300 and specification=btrim(specification) and specification !~ '[[:cntrl:]]'),
 source_pack_count integer check(source_pack_count between 1 and 100000),
 actual_cost_cents integer not null check(actual_cost_cents between 1 and 100000000),
 version integer not null default 1 check(version>0),source_row integer check(source_row>0),
 review_notes jsonb not null default '[]' check(jsonb_typeof(review_notes)='array' and jsonb_array_length(review_notes)<=30),
 updated_at timestamptz not null default now()
);
create unique index fulfillment_pricing_cost_code on app_private.fulfillment_pricing_cost_rows(owner_tenant_id,lower(source_code));
create table app_private.fulfillment_pricing_cost_events(
 id uuid primary key default gen_random_uuid(),owner_tenant_id uuid not null references public.tenants(id),
 row_id uuid not null references app_private.fulfillment_pricing_cost_rows(id),actor_user_id uuid not null references auth.users(id),
 request_id uuid not null,payload jsonb not null,result jsonb not null,created_at timestamptz not null default now(),
 unique(actor_user_id,request_id)
);
alter table app_private.fulfillment_pricing_workbooks enable row level security;
alter table app_private.fulfillment_pricing_sheet_shares enable row level security;
alter table app_private.fulfillment_pricing_cost_rows enable row level security;
alter table app_private.fulfillment_pricing_cost_events enable row level security;
revoke all on app_private.fulfillment_pricing_workbooks,app_private.fulfillment_pricing_sheet_shares,
 app_private.fulfillment_pricing_cost_rows,app_private.fulfillment_pricing_cost_events from public,anon,authenticated,service_role;
create trigger protect_fulfillment_approved_price_workbook before update or delete on app_private.fulfillment_pricing_workbooks
 for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_fulfillment_cost_edit_event before update or delete on app_private.fulfillment_pricing_cost_events
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.require_pricing_cost_manager(p_owner uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();
begin
 perform 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null
  and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()) for share nowait;
 if not found then raise exception 'pricing_worksheet_manager_required' using errcode='42501';end if;
 perform 1 from public.fulfillment_provider_accounts p
  join public.tenants t on t.id=p.operator_tenant_id and t.status='active' and t.deleted_at is null
  join public.fulfillment_provider_members m on m.provider_id=p.id and m.user_id=actor and m.role='provider_manager' and m.status='active'
  join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
  where p.operator_tenant_id=p_owner and p.status='active' for share of p,t,m,s nowait;
 if not found then raise exception 'pricing_worksheet_manager_required' using errcode='42501';end if;
 return actor;
exception when lock_not_available then raise exception 'pricing_worksheet_busy' using errcode='40001';
end$$;
revoke all on function app_private.require_pricing_cost_manager(uuid) from public,anon,authenticated,service_role;

create function app_private.pricing_cost_draft(p_cost integer,p_count integer) returns jsonb
language plpgsql immutable set search_path='' as $$
declare two bigint:=p_cost::bigint*2+5250;three bigint:=p_cost::bigint*3+5250;retail bigint:=p_cost::bigint*6;
begin
 if p_count is distinct from 10 or p_cost is null or p_cost not between 1 and 100000000 then return null;end if;
 return jsonb_build_object(
  'tier_2',jsonb_build_object('single',(two+5)/10+500,'six',(two*41+39)/78,'ten',two,'twelve',(two*85+39)/78),
  'tier_3',jsonb_build_object('single',(three+5)/10+500,'six',(three*41+39)/78,'ten',three,'twelve',(three*85+39)/78),
  'retail',jsonb_build_object('single',(retail+5)/10,'six',(retail*6+5)/10,'ten',retail,'twelve',(retail*12+5)/10));
end$$;
revoke all on function app_private.pricing_cost_draft(integer,integer) from public,anon,authenticated,service_role;

create function app_private.pricing_cost_projection(r app_private.fulfillment_pricing_cost_rows) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('id',r.id,'owner_tenant_id',r.owner_tenant_id,'source_code',r.source_code,'name',r.name,
  'specification',r.specification,'source_pack_count',r.source_pack_count,'actual_cost_cents',r.actual_cost_cents,
  'version',r.version,'source_row',r.source_row,'review_notes',r.review_notes,
  'draft_prices',app_private.pricing_cost_draft(r.actual_cost_cents,r.source_pack_count));
$$;
revoke all on function app_private.pricing_cost_projection(app_private.fulfillment_pricing_cost_rows) from public,anon,authenticated,service_role;

create function public.read_fulfillment_pricing_worksheet(p_owner uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();manager boolean:=false;
 book app_private.fulfillment_pricing_workbooks;company text;costs jsonb:='[]';
begin
 if not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null) or
  not exists(select 1 from public.fulfillment_provider_accounts p
   join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
   join public.tenants t on t.id=p.operator_tenant_id and t.status='active' and t.deleted_at is null
   where p.operator_tenant_id=p_owner and p.status='active') then
  raise exception 'pricing_worksheet_access_denied' using errcode='42501';end if;
 begin perform app_private.require_pricing_cost_manager(p_owner);manager:=true;
 exception when insufficient_privilege then manager:=false;end;
 if not manager and not exists(select 1 from app_private.fulfillment_pricing_sheet_shares share
  join public.tenants t on t.id=share.reader_tenant_id and t.status='active' and t.deleted_at is null
  where share.owner_tenant_id=p_owner and
   (app_private.has_fulfillment_client_capability(actor,share.reader_tenant_id,'client.pos.checkout') or
    app_private.has_fulfillment_client_capability(actor,share.reader_tenant_id,'client.sales.create') or
    app_private.has_fulfillment_client_capability(actor,share.reader_tenant_id,'client.pricing.manage')))
 then raise exception 'pricing_worksheet_access_denied' using errcode='42501';end if;
 select * into book from app_private.fulfillment_pricing_workbooks where owner_tenant_id=p_owner;
 select name into company from public.tenants where id=p_owner and status='active' and deleted_at is null;
 if book.owner_tenant_id is null or company is null then raise exception 'pricing_worksheet_not_installed' using errcode='23514';end if;
 if manager then select coalesce(jsonb_agg(app_private.pricing_cost_projection(r) order by r.source_row nulls last,r.source_code,r.id),'[]')
  into costs from app_private.fulfillment_pricing_cost_rows r where r.owner_tenant_id=p_owner;end if;
 return jsonb_build_object('owner_tenant_id',p_owner,'owner_name',company,'can_edit_costs',manager,
  'approved_wholesale',book.approved_wholesale,'preserved_prices',book.preserved_source_prices,'cost_rows',costs,'retail_multiplier',6,'retail_approved',false);
end$$;
revoke all on function public.read_fulfillment_pricing_worksheet(uuid) from public,anon,service_role;
grant execute on function public.read_fulfillment_pricing_worksheet(uuid) to authenticated;

create function public.list_fulfillment_pricing_worksheets() returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();
begin
 if not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null) then
  raise exception 'pricing_worksheet_access_denied' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('owner_tenant_id',book.owner_tenant_id,'name',t.name) order by t.name)
  from app_private.fulfillment_pricing_workbooks book
  join public.tenants t on t.id=book.owner_tenant_id and t.status='active' and t.deleted_at is null
  where exists(select 1 from public.fulfillment_provider_accounts p
   join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
   where p.operator_tenant_id=book.owner_tenant_id and p.status='active' and
    (exists(select 1 from public.fulfillment_provider_members m where m.provider_id=p.id and m.user_id=actor and m.role='provider_manager' and m.status='active') or
     exists(select 1 from app_private.fulfillment_pricing_sheet_shares share where share.owner_tenant_id=book.owner_tenant_id and
      (app_private.has_fulfillment_client_capability(actor,share.reader_tenant_id,'client.pos.checkout') or
       app_private.has_fulfillment_client_capability(actor,share.reader_tenant_id,'client.sales.create') or
       app_private.has_fulfillment_client_capability(actor,share.reader_tenant_id,'client.pricing.manage')))))),'[]');
end$$;
revoke all on function public.list_fulfillment_pricing_worksheets() from public,anon,service_role;
grant execute on function public.list_fulfillment_pricing_worksheets() to authenticated;

create function public.save_fulfillment_pricing_cost(p_owner uuid,p_row uuid,p_version integer,p_edit jsonb,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_pricing_cost_manager(p_owner);payload jsonb;replay jsonb;result jsonb;
 previous app_private.fulfillment_pricing_cost_rows;current_row app_private.fulfillment_pricing_cost_rows;
 cost integer;pack integer;key text;
begin
 if p_row is null or p_request is null or p_version is null or p_version not between 0 and 2147483646 or
  p_edit is null or jsonb_typeof(p_edit) is distinct from 'object' or
  not(p_edit ?& array['source_code','name','specification','actual_cost_cents','source_pack_count']) or
  p_edit-array['source_code','name','specification','actual_cost_cents','source_pack_count']<>'{}'::jsonb then
 raise exception 'pricing_cost_invalid' using errcode='22023';end if;
 foreach key in array array['source_code','name','specification'] loop
  if jsonb_typeof(p_edit->key) is distinct from 'string' or length(p_edit->>key) not between 1 and
   (case key when 'source_code' then 80 when 'name' then 200 else 300 end) or
   p_edit->>key is distinct from btrim(p_edit->>key) or p_edit->>key ~ '[[:cntrl:]]' then
   raise exception 'pricing_cost_invalid' using errcode='22023';end if;
 end loop;
 if jsonb_typeof(p_edit->'actual_cost_cents') is distinct from 'number' or p_edit->>'actual_cost_cents' !~ '^[1-9][0-9]{0,8}$' then
  raise exception 'pricing_cost_invalid' using errcode='22023';end if;
 cost:=(p_edit->>'actual_cost_cents')::integer;
 if cost not between 1 and 100000000 then raise exception 'pricing_cost_invalid' using errcode='22023';end if;
 if p_edit->'source_pack_count'<>'null'::jsonb then
  if jsonb_typeof(p_edit->'source_pack_count') is distinct from 'number' or p_edit->>'source_pack_count' !~ '^[1-9][0-9]{0,5}$' then
   raise exception 'pricing_cost_invalid' using errcode='22023';end if;
  pack:=(p_edit->>'source_pack_count')::integer;
  if pack>100000 then raise exception 'pricing_cost_invalid' using errcode='22023';end if;
 end if;
 payload:=jsonb_build_object('owner',p_owner,'row',p_row,'expected_version',p_version,'edit',p_edit);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'pricing_cost_save',payload);
 perform app_private.require_pricing_cost_manager(p_owner);
 if replay is not null then return replay||jsonb_build_object('replayed',true);end if;
 perform 1 from app_private.fulfillment_pricing_workbooks where owner_tenant_id=p_owner for share nowait;
 if not found then raise exception 'pricing_worksheet_not_installed' using errcode='23514';end if;
 select * into previous from app_private.fulfillment_pricing_cost_rows where id=p_row for update nowait;
 if p_version=0 then
  if previous.id is not null then raise exception 'pricing_cost_changed' using errcode='40001';end if;
  insert into app_private.fulfillment_pricing_cost_rows(id,owner_tenant_id,source_code,name,specification,actual_cost_cents,source_pack_count)
   values(p_row,p_owner,p_edit->>'source_code',p_edit->>'name',p_edit->>'specification',cost,pack) returning * into current_row;
 else
  if previous.id is null or previous.owner_tenant_id<>p_owner or previous.version<>p_version then
   raise exception 'pricing_cost_changed' using errcode='40001';end if;
  update app_private.fulfillment_pricing_cost_rows set source_code=p_edit->>'source_code',name=p_edit->>'name',
   specification=p_edit->>'specification',actual_cost_cents=cost,source_pack_count=pack,version=version+1,updated_at=clock_timestamp()
   where id=p_row and owner_tenant_id=p_owner returning * into current_row;
 end if;
 result:=jsonb_build_object('owner_tenant_id',p_owner,'request_id',p_request,'actor_user_id',actor,
  'row',app_private.pricing_cost_projection(current_row),'status','cost_saved_prices_are_drafts',
  'prices_published',false,'inventory_changed',false,'payments_changed',false,'replayed',false);
 insert into app_private.fulfillment_pricing_cost_events(owner_tenant_id,row_id,actor_user_id,request_id,payload,result)
  values(p_owner,p_row,actor,p_request,payload||jsonb_build_object('previous_row',case when previous.id is null then null else app_private.pricing_cost_projection(previous) end),result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'pricing_cost_save',payload,result);
exception when lock_not_available then raise exception 'pricing_worksheet_busy' using errcode='40001';
end$$;
revoke all on function public.save_fulfillment_pricing_cost(uuid,uuid,integer,jsonb,uuid) from public,anon,service_role;
grant execute on function public.save_fulfillment_pricing_cost(uuid,uuid,integer,jsonb,uuid) to authenticated;

create function public.read_fulfillment_pricing_cost_receipt(p_owner uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_pricing_cost_manager(p_owner);result jsonb;
begin
 select e.result into result from app_private.fulfillment_pricing_cost_events e
  where e.owner_tenant_id=p_owner and e.actor_user_id=actor and e.request_id=p_request;
 return result;
end$$;
revoke all on function public.read_fulfillment_pricing_cost_receipt(uuid,uuid) from public,anon,service_role;
grant execute on function public.read_fulfillment_pricing_cost_receipt(uuid,uuid) to authenticated;
commit;
