-- Reported opening counts are not receipts, registered SKUs or sellable inventory.
begin;
create table app_private.fulfillment_opening_counts (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id),
 source_key text not null, source_label text not null, source_sha256 text not null check(source_sha256~'^[a-f0-9]{64}$'),
 lines jsonb not null check(jsonb_typeof(lines)='array'),
 created_by uuid not null references auth.users(id), request_id uuid not null, created_at timestamptz not null default clock_timestamp(),
 unique(tenant_id,source_key),unique(tenant_id,source_sha256),unique(created_by,request_id)
);
create table app_private.fulfillment_opening_count_adjustments (
 id bigint generated always as identity primary key, import_id uuid not null references app_private.fulfillment_opening_counts(id),
 row_number integer not null check(row_number>0), version integer not null check(version>0),
 quantity integer not null check(quantity>=0), reason text not null check(length(reason) between 1 and 500),
 actor_id uuid not null references auth.users(id),request_id uuid not null, created_at timestamptz not null default clock_timestamp(),
 unique(import_id,row_number,version),unique(actor_id,request_id)
);
alter table app_private.fulfillment_opening_counts enable row level security;
alter table app_private.fulfillment_opening_count_adjustments enable row level security;
revoke all on app_private.fulfillment_opening_counts,app_private.fulfillment_opening_count_adjustments from public,anon,authenticated,service_role;
create trigger immutable_opening_count before update or delete on app_private.fulfillment_opening_counts for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger immutable_opening_count_adjustment before update or delete on app_private.fulfillment_opening_count_adjustments for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.require_opening_count_manager(p_tenant uuid) returns uuid
language plpgsql security definer set search_path='' as $$declare actor uuid:=app_private.require_fulfillment_actor();begin
 if not(app_private.has_fulfillment_client_capability(actor,p_tenant,'client.settings.manage') or app_private.is_direct_tenant_owner(actor,p_tenant)) then raise exception 'opening_count_manager_required' using errcode='42501';end if;
 return actor;
end$$;
revoke all on function app_private.require_opening_count_manager(uuid) from public,anon,authenticated,service_role;

create function app_private.lock_opening_count_manager(p_tenant uuid,p_actor uuid) returns void
language plpgsql security definer set search_path='' as $$begin
 perform 1 from public.tenants where id=p_tenant for share;
 perform 1 from public.fulfillment_client_entitlements where client_tenant_id=p_tenant for share;
 perform 1 from public.fulfillment_client_members where client_tenant_id=p_tenant and user_id=p_actor for share;
 perform 1 from public.tenant_members where tenant_id=p_tenant and user_id=p_actor for share;
 perform 1 from public.platform_members where user_id=p_actor for share;
 if app_private.require_opening_count_manager(p_tenant)<>p_actor then raise exception 'opening_count_actor_changed' using errcode='42501';end if;
end$$;
revoke all on function app_private.lock_opening_count_manager(uuid,uuid) from public,anon,authenticated,service_role;

create function public.read_fulfillment_opening_counts(p_tenant uuid,p_import uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$declare chosen app_private.fulfillment_opening_counts;begin
 perform app_private.require_opening_count_manager(p_tenant);
 select * into chosen from app_private.fulfillment_opening_counts where tenant_id=p_tenant and (p_import is null or id=p_import) order by created_at desc,id limit 1;
 if p_import is not null and chosen.id is null then raise exception 'opening_count_not_available' using errcode='42501';end if;
 return jsonb_build_object('tenant_id',p_tenant,'imports',coalesce((select jsonb_agg(v order by v->>'created_at' desc) from (
  select jsonb_build_object('id',id,'source_label',source_label,'source_key',source_key,'source_sha256',source_sha256,'created_at',created_at,'row_count',jsonb_array_length(lines)) v
  from app_private.fulfillment_opening_counts where tenant_id=p_tenant order by created_at desc,id limit 50) l),'[]'::jsonb),
  'selected_id',chosen.id,'lines',coalesce((select jsonb_agg(line||jsonb_build_object('quantity',coalesce(a.quantity,(line->>'reported_quantity')::integer),'version',coalesce(a.version,0),'adjustment_reason',a.reason) order by (line->>'row_number')::integer)
  from jsonb_array_elements(chosen.lines) line left join lateral (select quantity,version,reason from app_private.fulfillment_opening_count_adjustments
   where import_id=chosen.id and row_number=(line->>'row_number')::integer order by version desc limit 1) a on true),'[]'::jsonb));
end$$;

create function public.import_fulfillment_opening_counts(p_tenant uuid,p_source_key text,p_source_label text,p_source_sha256 text,p_lines jsonb,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_opening_count_manager(p_tenant);saved app_private.fulfillment_opening_counts;line jsonb;seen integer[]:='{}';n integer;begin
 if p_request is null or p_source_key is null or p_source_key!~'^[a-z0-9][a-z0-9._-]{0,99}$' or p_source_label is null or length(btrim(p_source_label)) not between 1 and 200
  or p_source_sha256 is null or p_source_sha256!~'^[a-f0-9]{64}$' or p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 500 or pg_column_size(p_lines)>2097152 then
  raise exception 'opening_count_source_required' using errcode='22023';end if;
 for line in select * from jsonb_array_elements(p_lines) loop
  if jsonb_typeof(line)<>'object' or (select count(*) from jsonb_object_keys(line))<>10
   or not(line ?& array['row_number','warehouse','product','strength','container','packaging','reported_quantity','lot_text','expiry_text','notes'])
   or jsonb_typeof(line->'row_number')<>'number' or line->>'row_number'!~'^[1-9][0-9]{0,3}$'
   or jsonb_typeof(line->'reported_quantity')<>'number' or line->>'reported_quantity'!~'^(0|[1-9][0-9]{0,8})$'
   or exists(select 1 from jsonb_each(line) e where e.key not in('row_number','reported_quantity') and (jsonb_typeof(e.value)<>'string' or length(e.value#>>'{}')>1000 or e.value#>>'{}'~'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]'))
   or length(btrim(line->>'product'))<1 or length(btrim(line->>'warehouse'))<1 or length(btrim(line->>'packaging'))<1 then
   raise exception 'opening_count_line_invalid' using errcode='22023';end if;
  n:=(line->>'row_number')::integer;if n=any(seen) then raise exception 'opening_count_duplicate_line' using errcode='22023';end if;seen:=array_append(seen,n);
 end loop;
 perform pg_advisory_xact_lock(hashtextextended('opening-count-request:'||actor::text||':'||p_request::text,0));
 perform pg_advisory_xact_lock(hashtextextended('opening-count-source:'||p_tenant::text||':'||p_source_key,0));
 perform app_private.lock_opening_count_manager(p_tenant,actor);
 select * into saved from app_private.fulfillment_opening_counts where created_by=actor and request_id=p_request;
 if saved.id is not null and (saved.tenant_id<>p_tenant or saved.source_key<>p_source_key) then raise exception 'opening_count_request_conflict' using errcode='23505';end if;
 select * into saved from app_private.fulfillment_opening_counts where tenant_id=p_tenant and source_key=p_source_key;
 if saved.id is not null then
  if saved.source_label<>p_source_label or saved.source_sha256<>p_source_sha256 or saved.lines<>p_lines then raise exception 'opening_count_source_conflict' using errcode='23505';end if;
 else
  insert into app_private.fulfillment_opening_counts(tenant_id,source_key,source_label,source_sha256,lines,created_by,request_id)
  values(p_tenant,p_source_key,p_source_label,p_source_sha256,p_lines,actor,p_request) returning * into saved;
  insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id) values(p_tenant,actor,'opening_count_imported',saved.id);
 end if;
 return public.read_fulfillment_opening_counts(p_tenant,saved.id);
end$$;

create function public.adjust_fulfillment_opening_count(p_tenant uuid,p_import uuid,p_row integer,p_expected_version integer,p_quantity integer,p_reason text,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_opening_count_manager(p_tenant);saved app_private.fulfillment_opening_counts;prior app_private.fulfillment_opening_count_adjustments;v integer;begin
 if p_request is null or p_quantity is null or p_quantity<0 or p_expected_version is null or p_expected_version<0 or p_reason is null or length(btrim(p_reason)) not between 1 and 500 then raise exception 'opening_count_adjustment_required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('opening-count-adjustment:'||actor::text||':'||p_request::text,0));
 select * into saved from app_private.fulfillment_opening_counts where tenant_id=p_tenant and id=p_import;
 if saved.id is null or not exists(select 1 from jsonb_array_elements(saved.lines) line where (line->>'row_number')::integer=p_row) then raise exception 'opening_count_not_available' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('opening-count-line:'||p_import::text||':'||p_row::text,0));
 perform app_private.lock_opening_count_manager(p_tenant,actor);
 select * into prior from app_private.fulfillment_opening_count_adjustments where actor_id=actor and request_id=p_request;
 if prior.id is not null then
  if prior.import_id<>p_import or prior.row_number<>p_row or prior.version<>p_expected_version+1 or prior.quantity<>p_quantity or prior.reason<>btrim(p_reason) then raise exception 'opening_count_adjustment_conflict' using errcode='23505';end if;
 else
  select coalesce(max(version),0) into v from app_private.fulfillment_opening_count_adjustments where import_id=p_import and row_number=p_row;
  if v<>p_expected_version then raise exception 'opening_count_changed' using errcode='40001';end if;
  insert into app_private.fulfillment_opening_count_adjustments(import_id,row_number,version,quantity,reason,actor_id,request_id) values(p_import,p_row,v+1,p_quantity,btrim(p_reason),actor,p_request) returning * into prior;
  insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id) values(p_tenant,actor,'opening_count_adjusted',p_import);
 end if;
 return jsonb_build_object('tenant_id',p_tenant,'import_id',p_import,'row_number',p_row,'quantity',prior.quantity,'version',prior.version,'request_id',prior.request_id);
end$$;
revoke all on function public.read_fulfillment_opening_counts(uuid,uuid),public.import_fulfillment_opening_counts(uuid,text,text,text,jsonb,uuid),public.adjust_fulfillment_opening_count(uuid,uuid,integer,integer,integer,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_opening_counts(uuid,uuid),public.import_fulfillment_opening_counts(uuid,text,text,text,jsonb,uuid),public.adjust_fulfillment_opening_count(uuid,uuid,integer,integer,integer,text,uuid) to authenticated;
commit;
