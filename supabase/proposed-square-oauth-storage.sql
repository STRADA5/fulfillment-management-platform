-- Private OAuth intent and encrypted-token storage. No provider or membership is activated here.
begin;
create table app_private.square_oauth_flows(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id),
 actor_id uuid not null references auth.users(id),provider_id uuid not null,request_id uuid not null,
 environment text not null check(environment in('test','live')),application_id text not null,
 state_sha256 text not null unique check(state_sha256~'^[a-f0-9]{64}$'),
 status text not null default 'pending' check(status in('pending','exchanging','completed','denied')),
 claim_id uuid,created_at timestamptz not null default clock_timestamp(),expires_at timestamptz not null default clock_timestamp()+interval '10 minutes',
 unique(actor_id,request_id)
);
create table app_private.square_oauth_connections(
 provider_id uuid primary key,tenant_id uuid not null references public.tenants(id),
 environment text not null check(environment in('test','live')),application_id text not null,merchant_id text not null,
 token_envelope jsonb not null,token_expires_at timestamptz not null,scopes text[] not null,
 status text not null default 'pending_review' check(status in('pending_review','revoked')),
 version integer not null default 1 check(version>0),refresh_claim uuid,refresh_until timestamptz,
 authorized_by uuid not null references auth.users(id),authorized_at timestamptz not null default clock_timestamp(),
 unique(tenant_id,environment,application_id),unique(environment,merchant_id),
 check((refresh_claim is null)=(refresh_until is null))
);
create table app_private.square_oauth_events(
 id bigint generated always as identity primary key,flow_id uuid references app_private.square_oauth_flows(id),
 provider_id uuid not null,tenant_id uuid not null references public.tenants(id),
 event_type text not null check(event_type in('prepared','claimed','authorized','refreshed','denied')),
 version integer,actor_id uuid references auth.users(id),request_id uuid,receipt jsonb,
 created_at timestamptz not null default clock_timestamp(),unique(provider_id,event_type,request_id)
);
create table app_private.square_oauth_revocations(
 id bigint generated always as identity primary key,environment text not null check(environment in('test','live')),
 application_id text not null,merchant_id text not null,event_id text not null,event_created_at timestamptz not null,
 payload_sha256 text not null check(payload_sha256~'^[a-f0-9]{64}$'),created_at timestamptz not null default clock_timestamp(),
 unique(environment,application_id,event_id)
);
alter table app_private.square_oauth_flows enable row level security;
alter table app_private.square_oauth_connections enable row level security;
alter table app_private.square_oauth_events enable row level security;
alter table app_private.square_oauth_revocations enable row level security;
revoke all on app_private.square_oauth_flows,app_private.square_oauth_connections,app_private.square_oauth_events,app_private.square_oauth_revocations from public,anon,authenticated,service_role;
create trigger immutable_square_oauth_event before update or delete on app_private.square_oauth_events for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger immutable_square_oauth_revocation before update or delete on app_private.square_oauth_revocations for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.lock_square_oauth_owner(p_tenant uuid,p_actor uuid) returns void
language plpgsql security definer set search_path='' as $$begin
 perform 1 from public.tenants where id=p_tenant for share;
 perform 1 from public.fulfillment_client_entitlements where client_tenant_id=p_tenant for share;
 perform 1 from public.fulfillment_client_members where client_tenant_id=p_tenant and user_id=p_actor for share;
 perform 1 from public.tenant_members where tenant_id=p_tenant and user_id=p_actor for share;
 perform 1 from public.platform_members where user_id=p_actor for share;
 if not(app_private.has_fulfillment_client_capability(p_actor,p_tenant,'client.owners.manage') or app_private.is_direct_tenant_owner(p_actor,p_tenant)) then raise exception 'square_oauth_company_owner_required' using errcode='42501';end if;
end$$;
revoke all on function app_private.lock_square_oauth_owner(uuid,uuid) from public,anon,authenticated,service_role;

create function public.prepare_square_oauth_flow(p_tenant uuid,p_environment text,p_application text,p_state_sha256 text,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$declare actor uuid:=app_private.require_fulfillment_actor();f app_private.square_oauth_flows;provider uuid;begin
 if p_environment is null or p_environment not in('test','live') or p_application is null or p_application!~'^[A-Za-z0-9_-]{1,191}$' or p_state_sha256 is null or p_state_sha256!~'^[a-f0-9]{64}$' or p_request is null then raise exception 'square_oauth_intent_invalid' using errcode='22023';end if;
 perform app_private.lock_square_oauth_owner(p_tenant,actor);
 perform pg_advisory_xact_lock(hashtextextended('square-oauth-intent:'||actor||':'||p_request,0));
 select * into f from app_private.square_oauth_flows where actor_id=actor and request_id=p_request;
 if f.id is not null then
  if f.tenant_id<>p_tenant or f.environment<>p_environment or f.application_id<>p_application or f.state_sha256<>p_state_sha256 then raise exception 'square_oauth_intent_conflict' using errcode='23514';end if;
 else
  perform app_private.lock_payment_oauth_v2(p_tenant);
  select provider_id into provider from app_private.square_oauth_connections where tenant_id=p_tenant and environment=p_environment and application_id=p_application;
  insert into app_private.square_oauth_flows(tenant_id,actor_id,provider_id,request_id,environment,application_id,state_sha256)
  values(p_tenant,actor,coalesce(provider,gen_random_uuid()),p_request,p_environment,p_application,p_state_sha256) returning * into f;
  insert into app_private.square_oauth_events(flow_id,provider_id,tenant_id,event_type,actor_id) values(f.id,f.provider_id,p_tenant,'prepared',actor);
 end if;
 return jsonb_build_object('flow_id',f.id,'provider_id',f.provider_id,'tenant_id',f.tenant_id,'status',f.status,'expires_at',f.expires_at);
end$$;

create function public.claim_square_oauth_flow(p_state_sha256 text,p_environment text,p_application text,p_denied boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$declare actor uuid:=app_private.require_fulfillment_actor();f app_private.square_oauth_flows;begin
 select * into f from app_private.square_oauth_flows where state_sha256=p_state_sha256 and actor_id=actor;
 if f.id is null then raise exception 'square_oauth_intent_unavailable' using errcode='42501';end if;
 perform app_private.lock_square_oauth_owner(f.tenant_id,actor);
 select * into f from app_private.square_oauth_flows where id=f.id for update;
 if f.environment is distinct from p_environment or f.application_id is distinct from p_application or f.status<>'pending' or f.expires_at<=clock_timestamp() or p_denied is null then raise exception 'square_oauth_intent_consumed' using errcode='40001';end if;
 update app_private.square_oauth_flows set status=case when p_denied then 'denied' else 'exchanging' end,claim_id=case when p_denied then null else gen_random_uuid() end where id=f.id returning * into f;
 insert into app_private.square_oauth_events(flow_id,provider_id,tenant_id,event_type,actor_id) values(f.id,f.provider_id,f.tenant_id,case when p_denied then 'denied' else 'claimed' end,actor);
 return jsonb_build_object('flow_id',f.id,'provider_id',f.provider_id,'tenant_id',f.tenant_id,'environment',f.environment,'application_id',f.application_id,'status',f.status,'claim_id',f.claim_id);
end$$;

create function app_private.validate_square_token_storage(p_envelope jsonb,p_expires timestamptz,p_scopes text[]) returns void
language plpgsql set search_path='' as $$begin
 if p_expires is null or p_expires<=clock_timestamp() or p_expires>clock_timestamp()+interval '32 days' or p_scopes is distinct from array['DISPUTES_READ','MERCHANT_PROFILE_READ','ORDERS_READ','ORDERS_WRITE','PAYMENTS_READ','PAYMENTS_WRITE']::text[]
  or p_envelope is null or jsonb_typeof(p_envelope)<>'object' or not(p_envelope ?& array['version','keyId','iv','tag','ciphertext']) or (select count(*) from jsonb_object_keys(p_envelope))<>5
  or p_envelope->>'version' is distinct from '1' or jsonb_typeof(p_envelope->'version') is distinct from 'number'
  or jsonb_typeof(p_envelope->'keyId') is distinct from 'string' or p_envelope->>'keyId'!~'^[A-Za-z0-9_-]{1,191}$'
  or jsonb_typeof(p_envelope->'iv') is distinct from 'string' or p_envelope->>'iv'!~'^[A-Za-z0-9_-]{16}$'
  or jsonb_typeof(p_envelope->'tag') is distinct from 'string' or p_envelope->>'tag'!~'^[A-Za-z0-9_-]{22}$'
  or jsonb_typeof(p_envelope->'ciphertext') is distinct from 'string' or length(p_envelope->>'ciphertext') not between 1 and 524288 or p_envelope->>'ciphertext'!~'^[A-Za-z0-9_-]+$'
 then raise exception 'square_oauth_encrypted_token_required' using errcode='22023';end if;
end$$;
revoke all on function app_private.validate_square_token_storage(jsonb,timestamptz,text[]) from public,anon,authenticated,service_role;

create function public.complete_square_oauth_flow(p_flow uuid,p_claim uuid,p_merchant text,p_expires timestamptz,p_scopes text[],p_envelope jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$declare f app_private.square_oauth_flows;c app_private.square_oauth_connections;begin
 if auth.role() is distinct from 'service_role' then raise exception 'square_oauth_service_required' using errcode='42501';end if;
 perform app_private.validate_square_token_storage(p_envelope,p_expires,p_scopes);
 select * into f from app_private.square_oauth_flows where id=p_flow;
 if f.id is null or p_merchant is null or p_merchant!~'^[A-Za-z0-9_-]{1,191}$' then raise exception 'square_oauth_intent_unavailable' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('square-oauth-revocation:'||f.environment||':'||f.application_id||':'||p_merchant,0));
 perform app_private.lock_square_oauth_owner(f.tenant_id,f.actor_id);perform app_private.lock_payment_oauth_v2(f.tenant_id);
 select * into f from app_private.square_oauth_flows where id=p_flow for update;
 if f.claim_id is distinct from p_claim or p_claim is null or f.status not in('exchanging','completed') then raise exception 'square_oauth_claim_invalid' using errcode='40001';end if;
 select * into c from app_private.square_oauth_connections where provider_id=f.provider_id for update;
 if f.status='completed' then
  if c.provider_id is null or c.merchant_id<>p_merchant or c.token_envelope<>p_envelope or c.token_expires_at<>p_expires then raise exception 'square_oauth_commit_conflict' using errcode='23514';end if;
  return jsonb_build_object('provider_id',c.provider_id,'status',c.status,'version',c.version);
 end if;
 if f.expires_at<=clock_timestamp() or (c.provider_id is not null and c.merchant_id<>p_merchant) then raise exception 'square_oauth_connection_changed' using errcode='40001';end if;
 if exists(select 1 from app_private.square_oauth_revocations r where r.environment=f.environment and r.application_id=f.application_id and r.merchant_id=p_merchant and r.event_created_at>=f.created_at) then raise exception 'square_oauth_authorization_revoked' using errcode='40001';end if;
 insert into app_private.square_oauth_connections(provider_id,tenant_id,environment,application_id,merchant_id,token_envelope,token_expires_at,scopes,authorized_by,authorized_at)
 values(f.provider_id,f.tenant_id,f.environment,f.application_id,p_merchant,p_envelope,p_expires,p_scopes,f.actor_id,f.created_at)
 on conflict(provider_id) do update set token_envelope=excluded.token_envelope,token_expires_at=excluded.token_expires_at,scopes=excluded.scopes,status='pending_review',version=app_private.square_oauth_connections.version+1,refresh_claim=null,refresh_until=null,authorized_by=excluded.authorized_by,authorized_at=excluded.authorized_at
 returning * into c;
 update app_private.square_oauth_flows set status='completed' where id=f.id;
 insert into app_private.square_oauth_events(flow_id,provider_id,tenant_id,event_type,version,actor_id) values(f.id,c.provider_id,c.tenant_id,'authorized',c.version,f.actor_id);
 return jsonb_build_object('provider_id',c.provider_id,'status',c.status,'version',c.version);
end$$;

create function public.claim_square_oauth_refresh(p_provider uuid,p_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$declare c app_private.square_oauth_connections;begin
 if auth.role() is distinct from 'service_role' then raise exception 'square_oauth_service_required' using errcode='42501';end if;
 select * into c from app_private.square_oauth_connections where provider_id=p_provider for update;
 if c.provider_id is null or c.status='revoked' or c.version is distinct from p_version then raise exception 'square_oauth_refresh_unavailable' using errcode='40001';end if;
 if c.refresh_until>clock_timestamp() then return jsonb_build_object('status','busy');end if;
 update app_private.square_oauth_connections set refresh_claim=gen_random_uuid(),refresh_until=clock_timestamp()+interval '2 minutes' where provider_id=p_provider returning * into c;
 return jsonb_build_object('status','claimed','provider_id',c.provider_id,'tenant_id',c.tenant_id,'environment',c.environment,'application_id',c.application_id,'merchant_id',c.merchant_id,'version',c.version,'claim_id',c.refresh_claim,'token_envelope',c.token_envelope);
end$$;

create function public.complete_square_oauth_refresh(p_provider uuid,p_version integer,p_claim uuid,p_expires timestamptz,p_scopes text[],p_envelope jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$declare c app_private.square_oauth_connections;prior app_private.square_oauth_events;proof jsonb;begin
 if auth.role() is distinct from 'service_role' then raise exception 'square_oauth_service_required' using errcode='42501';end if;
 perform app_private.validate_square_token_storage(p_envelope,p_expires,p_scopes);
 select * into c from app_private.square_oauth_connections where provider_id=p_provider for update;
 proof:=jsonb_build_object('previous_version',p_version,'expires_epoch',extract(epoch from p_expires),'scopes',p_scopes,'envelope_sha256',encode(sha256(convert_to(p_envelope::text,'UTF8')),'hex'));
 select * into prior from app_private.square_oauth_events where provider_id=p_provider and event_type='refreshed' and request_id=p_claim;
 if prior.id is not null then
  if prior.receipt is distinct from proof then raise exception 'square_oauth_refresh_replay_conflict' using errcode='23514';end if;
  return jsonb_build_object('provider_id',prior.provider_id,'version',prior.version,'status','saved');
 end if;
 if c.provider_id is null or c.status='revoked' or c.version is distinct from p_version or p_claim is null or c.refresh_claim is distinct from p_claim or c.refresh_until<=clock_timestamp() or p_expires<c.token_expires_at then raise exception 'square_oauth_refresh_changed' using errcode='40001';end if;
 update app_private.square_oauth_connections set token_envelope=p_envelope,token_expires_at=p_expires,version=version+1,refresh_claim=null,refresh_until=null where provider_id=p_provider returning * into c;
 insert into app_private.square_oauth_events(provider_id,tenant_id,event_type,version,request_id,receipt) values(c.provider_id,c.tenant_id,'refreshed',c.version,p_claim,proof);
 return jsonb_build_object('provider_id',c.provider_id,'version',c.version,'status',c.status);
end$$;

create function public.read_square_oauth_status(p_tenant uuid) returns jsonb
language plpgsql security definer set search_path='' as $$declare actor uuid:=app_private.require_fulfillment_actor();begin
 perform app_private.lock_square_oauth_owner(p_tenant,actor);
 return jsonb_build_object('tenant_id',p_tenant,'connections',coalesce((select jsonb_agg(jsonb_build_object('provider_id',provider_id,'merchant_id',merchant_id,'environment',environment,'application_id',application_id,'status',status,'version',version,'scopes',scopes,'token_expires_at',token_expires_at) order by provider_id) from app_private.square_oauth_connections where tenant_id=p_tenant),'[]'::jsonb));
end$$;

create function public.read_square_oauth_flow(p_state_sha256 text,p_environment text,p_application text) returns jsonb
language plpgsql security definer set search_path='' as $$declare actor uuid:=app_private.require_fulfillment_actor();f app_private.square_oauth_flows;c app_private.square_oauth_connections;begin
 select * into f from app_private.square_oauth_flows where state_sha256=p_state_sha256 and actor_id=actor and environment=p_environment and application_id=p_application;
 if f.id is null then raise exception 'square_oauth_intent_unavailable' using errcode='42501';end if;
 perform app_private.lock_square_oauth_owner(f.tenant_id,actor);
 select * into c from app_private.square_oauth_connections where provider_id=f.provider_id;
 return jsonb_build_object('flow_id',f.id,'provider_id',f.provider_id,'tenant_id',f.tenant_id,'environment',f.environment,'application_id',f.application_id,'status',f.status,'expires_at',f.expires_at,'connection_status',c.status,'version',c.version);
end$$;

create function public.read_square_oauth_connection(p_provider uuid) returns jsonb
language plpgsql security definer set search_path='' as $$declare c app_private.square_oauth_connections;begin
 if auth.role() is distinct from 'service_role' then raise exception 'square_oauth_service_required' using errcode='42501';end if;
 select * into c from app_private.square_oauth_connections where provider_id=p_provider and status<>'revoked';
 if c.provider_id is null then raise exception 'square_oauth_connection_unavailable' using errcode='42501';end if;
 return jsonb_build_object('provider_id',c.provider_id,'tenant_id',c.tenant_id,'environment',c.environment,'application_id',c.application_id,'merchant_id',c.merchant_id,'status',c.status,'version',c.version,'token_expires_at',c.token_expires_at,'token_envelope',c.token_envelope);
end$$;

create function public.record_square_oauth_revocation(p_environment text,p_application text,p_merchant text,p_event text,p_created timestamptz,p_sha256 text) returns jsonb
language plpgsql security definer set search_path='' as $$declare c app_private.square_oauth_connections;prior app_private.square_oauth_revocations;begin
 if auth.role() is distinct from 'service_role' then raise exception 'square_oauth_service_required' using errcode='42501';end if;
 if p_environment is null or p_environment not in('test','live') or p_application is null or p_application!~'^[A-Za-z0-9_-]{1,191}$' or p_merchant is null or p_merchant!~'^[A-Za-z0-9_-]{1,191}$' or p_event is null or p_event!~'^[A-Za-z0-9_-]{1,255}$' or p_created is null or p_created<timestamptz '2000-01-01' or p_created>clock_timestamp()+interval '5 minutes' or p_sha256 is null or p_sha256!~'^[a-f0-9]{64}$' then raise exception 'square_oauth_revocation_invalid' using errcode='22023';end if;
 -- Serialize a signed event even when it beats initial authorization storage.
 perform pg_advisory_xact_lock(hashtextextended('square-oauth-revocation:'||p_environment||':'||p_application||':'||p_merchant,0));
 select * into prior from app_private.square_oauth_revocations where environment=p_environment and application_id=p_application and event_id=p_event;
 if prior.id is not null then
  if prior.merchant_id<>p_merchant or prior.event_created_at<>p_created or prior.payload_sha256<>p_sha256 then raise exception 'square_oauth_revocation_conflict' using errcode='23514';end if;
  return jsonb_build_object('reason','already-recorded');
 end if;
 insert into app_private.square_oauth_revocations(environment,application_id,merchant_id,event_id,event_created_at,payload_sha256) values(p_environment,p_application,p_merchant,p_event,p_created,p_sha256);
 select * into c from app_private.square_oauth_connections where environment=p_environment and application_id=p_application and merchant_id=p_merchant;
 if c.provider_id is null then return jsonb_build_object('reason','recorded-unmatched');end if;
 perform app_private.lock_payment_oauth_v2(c.tenant_id);
 select * into c from app_private.square_oauth_connections where provider_id=c.provider_id for update;
 if p_created<c.authorized_at then return jsonb_build_object('reason','recorded-stale');end if;
 update app_private.square_oauth_connections set status='revoked',version=version+1,refresh_claim=null,refresh_until=null where provider_id=c.provider_id;
 -- Existing personal-token and other-company providers are never altered by an OAuth event.
 if exists(select 1 from public.payment_providers p where p.id=c.provider_id and p.tenant_id=c.tenant_id and p.provider_type='square' and p.environment=p_environment and p.external_account_id=p_merchant and p.config_public?'oauthScopes' and p.config_public->>'oauthApplicationId'=p_application) then
  if p_environment='live' then
   perform public.revoke_oauth_payment_provider('square',p_merchant,p_event,'oauth.authorization.revoked',p_application,p_created);
  else
   update public.payment_providers set status='disabled',is_default=false,health_status='error',updated_at=now() where id=c.provider_id;
  end if;
 end if;
 return jsonb_build_object('reason','recorded-revoked');
end$$;

revoke all on function public.prepare_square_oauth_flow(uuid,text,text,text,uuid),public.claim_square_oauth_flow(text,text,text,boolean),public.complete_square_oauth_flow(uuid,uuid,text,timestamptz,text[],jsonb),public.claim_square_oauth_refresh(uuid,integer),public.complete_square_oauth_refresh(uuid,integer,uuid,timestamptz,text[],jsonb) from public,anon,authenticated,service_role;
revoke all on function public.read_square_oauth_status(uuid),public.read_square_oauth_connection(uuid) from public,anon,authenticated,service_role;
revoke all on function public.read_square_oauth_flow(text,text,text) from public,anon,authenticated,service_role;
revoke all on function public.record_square_oauth_revocation(text,text,text,text,timestamptz,text) from public,anon,authenticated,service_role;
grant execute on function public.prepare_square_oauth_flow(uuid,text,text,text,uuid),public.claim_square_oauth_flow(text,text,text,boolean) to authenticated;
grant execute on function public.read_square_oauth_status(uuid) to authenticated;
grant execute on function public.read_square_oauth_flow(text,text,text) to authenticated;
grant execute on function public.complete_square_oauth_flow(uuid,uuid,text,timestamptz,text[],jsonb),public.claim_square_oauth_refresh(uuid,integer),public.complete_square_oauth_refresh(uuid,integer,uuid,timestamptz,text[],jsonb) to service_role;
grant execute on function public.read_square_oauth_connection(uuid) to service_role;
grant execute on function public.record_square_oauth_revocation(text,text,text,text,timestamptz,text) to service_role;
commit;
