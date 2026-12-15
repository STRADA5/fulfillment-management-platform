-- Explicit installation authority, independent of Suite global platform membership.
-- No default account, grant, user or tenant is inserted by this bundle.
create table app_private.installation_administrators (
 user_id uuid primary key references auth.users(id) on delete restrict,
 status text not null check(status in('active','disabled')),
 role text not null default 'owner' check(role in('owner','admin','support')),
 approved_by uuid references auth.users(id) on delete restrict,
 approval_reference text not null check(length(btrim(approval_reference))>0),
 created_at timestamptz not null default now()
);
alter table app_private.installation_administrators enable row level security;
revoke all on app_private.installation_administrators from public,anon,authenticated,service_role;
create or replace function app_private.is_fulfillment_platform_admin(p_actor uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from app_private.installation_administrators m
 join auth.users u on u.id=m.user_id where m.user_id=p_actor and m.status='active' and m.role in('owner','admin')
 and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
$$;
revoke all on function app_private.is_fulfillment_platform_admin(uuid) from public,anon,authenticated,service_role;
-- The legacy shape is retained only for source compatibility, never read for authority.
-- Authenticated users cannot insert/read it or bootstrap themselves.
-- Independent installations must never send invitations to shared Suite URLs.
-- Preserve the guarded invitation/receipt operation; delivery is explicitly manual.
create or replace function public.invite_fulfillment_staff_v2(
 p_scope_kind text,p_provider uuid,p_client_tenant uuid,p_email text,p_role text,p_request uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;begin
 result:=public.invite_fulfillment_staff(p_scope_kind,p_provider,p_client_tenant,p_email,p_role,now()+interval '30 days',p_request);
 return result||jsonb_build_object('delivery_status','manual_delivery_required');
end$$;
revoke all on function public.invite_fulfillment_staff_v2(text,uuid,uuid,text,text,uuid) from public,anon,service_role;
grant execute on function public.invite_fulfillment_staff_v2(text,uuid,uuid,text,text,uuid) to authenticated;
-- Browser provider inspection is scoped and excludes all secret-reference columns.
create function public.can_inspect_fulfillment_payment_provider(p_tenant uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
 and exists(select 1 from auth.users u where u.id=auth.uid() and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
 and (app_private.has_fulfillment_client_capability(auth.uid(),p_tenant,'client.pos.manage')
 or app_private.has_fulfillment_client_capability(auth.uid(),p_tenant,'client.pos.checkout')
 or app_private.has_fulfillment_client_capability(auth.uid(),p_tenant,'client.orders.create'))
$$;
revoke all on function public.can_inspect_fulfillment_payment_provider(uuid) from public,anon,service_role;
grant execute on function public.can_inspect_fulfillment_payment_provider(uuid) to authenticated;
grant select(display_name,id,tenant_id,external_account_id,provider_type,environment,status,onboarding_status,health_status,deleted_at) on public.payment_providers to authenticated;
create policy standalone_provider_safe_read on public.payment_providers for select to authenticated
using (deleted_at is null and public.can_inspect_fulfillment_payment_provider(tenant_id));
-- Only the verified server webhook/opaque payment-link lanes need these records.
-- This does not grant EXECUTE on actor operations or direct stock/order writes.
grant select(display_name,id,tenant_id,external_account_id,provider_type,environment,status,onboarding_status,health_status,deleted_at) on public.payment_providers to service_role;
grant select(id,status,client_tenant_id,payment_provider_id,payment_transaction_id,amount_cents,expires_at) on public.pos_payment_attempts to service_role;
grant select(attempt_id,checkout_url,expires_at,token_sha256) on public.pos_payment_links to service_role;
grant select(id,tenant_id,provider_id,provider_type,order_id,external_id,amount_cents,currency,status) on public.payment_transactions to service_role;
-- Explicit pricing contract replaces Suite-brand slug inference. Missing setup
-- fails closed rather than switching a business onto another price basis.
create table app_private.organization_pricing_settings(
 tenant_id uuid primary key references public.tenants(id) on delete restrict,
 mode text not null check(mode in('standard','organization_tier')),
 approved_by uuid not null references auth.users(id) on delete restrict,
 approval_reference text not null check(length(btrim(approval_reference))>0),
 created_at timestamptz not null default now()
);
alter table app_private.organization_pricing_settings enable row level security;
revoke all on app_private.organization_pricing_settings from public,anon,authenticated,service_role;
create function app_private.organization_pricing_enabled(p_tenant uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare pricing text;begin
 select mode into pricing from app_private.organization_pricing_settings where tenant_id=p_tenant;
 if pricing is null then raise exception 'pos_pricing_setup_required' using errcode='23514';end if;
 return pricing='organization_tier';
end$$;
revoke all on function app_private.organization_pricing_enabled(uuid) from public,anon,authenticated,service_role;
do $pricing_adapter$
declare item record;definition text;count integer;old_gate text:='tenant.slug = ''strada-vitality''';new_gate text:='app_private.organization_pricing_enabled(tenant.id)';begin
 for item in select * from (values
 ('app_private.enforce_pos_organization_pricing()',1),
 ('public.manage_bulk_buyer(uuid,text,jsonb)',1),
 ('public.pos_quote_v3(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid)',3),
 ('public.read_pos_seller_workspace(uuid)',1)) targets(signature,expected) loop
 definition:=pg_get_functiondef(item.signature::regprocedure);
 count:=(length(definition)-length(replace(definition,old_gate,'')))/length(old_gate);
 if count<>item.expected then raise exception 'standalone_pricing_adapter_source_changed: %',item.signature;end if;
 execute replace(definition,old_gate,new_gate);
 end loop;
end $pricing_adapter$;
-- All operator RPCs recheck target Auth existence and current deletion/ban state.
-- A previously issued JWT cannot preserve fulfillment rights after suspension.
create or replace function app_private.require_fulfillment_actor()
returns uuid language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();begin
 if actor is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
 or not exists(select 1 from auth.users u where u.id=actor and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=now())) then
 raise exception 'fulfillment_access_denied' using errcode='42501';end if;
 return actor;
end$$;
revoke all on function app_private.require_fulfillment_actor() from public,anon,authenticated,service_role;

-- The compatibility shipment entrypoint also needs the current actor check,
-- even when called directly rather than through record_fulfillment_tracking.
do $tracking_actor$
declare definition text;expected text:='declare o public.orders; shipment uuid; existing public.shipments; begin';begin
 definition:=pg_get_functiondef('public.record_bulk_warehouse_shipment(uuid,uuid,text,text)'::regprocedure);
 if strpos(definition,expected)=0 then raise exception 'standalone_tracking_actor_source_changed';end if;
 execute replace(definition,expected,expected||' perform app_private.require_fulfillment_actor();');
end $tracking_actor$;
create or replace function app_private.require_bulk_seller(p_tenant uuid)
returns void language plpgsql security definer set search_path='' as $$begin
 perform app_private.require_fulfillment_actor();
 if auth.role()<>'authenticated' or not exists(select 1 from public.tenant_members m
 join public.tenants t on t.id=m.tenant_id where m.tenant_id=p_tenant and m.user_id=auth.uid()
 and m.status='active' and m.access_origin='tenant' and m.role in('owner','admin')
 and t.status='active' and t.deleted_at is null) then
 raise exception 'bulk_seller_access_denied' using errcode='42501';end if;
end$$;
revoke all on function app_private.require_bulk_seller(uuid) from public,anon,authenticated,service_role;
