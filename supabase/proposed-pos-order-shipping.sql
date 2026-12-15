-- Company-controlled delivery charges; source pricing and supplier shipping stay separate.
begin;
alter table public.pos_quotes add column shipping_cents integer not null default 0 check(shipping_cents between 0 and 100000000);
create table app_private.fulfillment_pos_shipping_tax_policies(
 client_tenant_id uuid not null references public.tenants(id),region text not null check(region~'^[A-Z]{2}$'),
 tax_treatment text not null check(tax_treatment in('taxable','exempt')),reference text not null check(length(btrim(reference)) between 1 and 500),
 version integer not null default 1 check(version>0),updated_by uuid not null references auth.users(id),updated_at timestamptz not null default now(),
 primary key(client_tenant_id,region)
);
alter table app_private.fulfillment_pos_shipping_tax_policies enable row level security;
revoke all on app_private.fulfillment_pos_shipping_tax_policies from public,anon,authenticated,service_role;

create function public.configure_pos_shipping_tax_policy(p_client uuid,p_region text,p_treatment text,p_reference text,p_version integer,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();row app_private.fulfillment_pos_shipping_tax_policies;payload jsonb;replay jsonb;result jsonb;
begin
 perform 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null and u.deleted_at is null and(u.banned_until is null or u.banned_until<=now()) for share nowait;
 if not found or not app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage') then raise exception 'shipping_tax_manager_required' using errcode='42501';end if;
 perform 1 from public.fulfillment_client_members where client_tenant_id=p_client and user_id=actor for share nowait;
 perform 1 from public.fulfillment_client_entitlements where client_tenant_id=p_client for share nowait;
 perform 1 from app_private.installation_administrators where user_id=actor for share nowait;
 perform 1 from public.platform_members where user_id=actor for share nowait;
 perform 1 from public.tenants where id=p_client for share nowait;
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage') then raise exception 'shipping_tax_manager_required' using errcode='42501';end if;
 if p_region is null or p_region!~'^[A-Z]{2}$' or p_treatment is null or p_treatment not in('taxable','exempt') or p_reference is null or length(btrim(p_reference)) not between 1 and 500 or p_version is null or p_version not between 0 and 2147483646 or p_request is null then raise exception 'shipping_tax_input_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('client',p_client,'region',p_region,'treatment',p_treatment,'reference',btrim(p_reference),'version',p_version);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'shipping_tax_policy',payload);if replay is not null then return replay;end if;
 perform pg_advisory_xact_lock(hashtextextended('pos_shipping_tax:'||p_client::text||':'||p_region,0));
 select * into row from app_private.fulfillment_pos_shipping_tax_policies where client_tenant_id=p_client and region=p_region for update;
 if coalesce(row.version,0)<>p_version then raise exception 'shipping_tax_policy_changed' using errcode='40001';end if;
 if row.client_tenant_id is null then insert into app_private.fulfillment_pos_shipping_tax_policies(client_tenant_id,region,tax_treatment,reference,updated_by)values(p_client,p_region,p_treatment,btrim(p_reference),actor)returning * into row;
 else update app_private.fulfillment_pos_shipping_tax_policies set tax_treatment=p_treatment,reference=btrim(p_reference),version=version+1,updated_by=actor,updated_at=clock_timestamp()where client_tenant_id=p_client and region=p_region returning * into row;end if;
 result:=jsonb_build_object('client_tenant_id',p_client,'region',p_region,'tax_treatment',p_treatment,'version',row.version,'request_id',p_request,'actor_user_id',actor);
 insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,metadata)values(p_client,actor,'pos_shipping_tax_policy_set',payload||result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'shipping_tax_policy',payload,result);
exception when lock_not_available then raise exception 'shipping_tax_policy_changed' using errcode='40001';end$$;
revoke all on function public.configure_pos_shipping_tax_policy(uuid,text,text,text,integer,uuid)from public,anon,service_role;
grant execute on function public.configure_pos_shipping_tax_policy(uuid,text,text,text,integer,uuid)to authenticated;

create function app_private.apply_pos_shipping_tax(p_client uuid,p_region text,p_shipping integer,p_calculation jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare policy app_private.fulfillment_pos_shipping_tax_policies;taxable bigint;tax bigint;total bigint;
begin
 if p_shipping is null or p_shipping not between 0 and 100000000 then raise exception 'pos_shipping_invalid' using errcode='22023';end if;
 if p_shipping=0 then return p_calculation||jsonb_build_object('shipping_cents',0,'shipping_policy_snapshot',null);end if;
 select * into policy from app_private.fulfillment_pos_shipping_tax_policies where client_tenant_id=p_client and region=p_region for share nowait;
 if policy.client_tenant_id is null then raise exception 'pos_shipping_tax_policy_required' using errcode='23514';end if;
 taxable:=(p_calculation->>'taxable_amount_cents')::bigint+case policy.tax_treatment when 'taxable' then p_shipping else 0 end;
 tax:=(taxable*(p_calculation->>'tax_rate_millionths')::bigint+500000)/1000000;
 total:=(p_calculation->>'subtotal_cents')::bigint-(p_calculation->>'discount_cents')::bigint+p_shipping+tax;
 if total>2000000000 then raise exception 'pos_shipping_invalid' using errcode='22023';end if;
 return p_calculation||jsonb_build_object('shipping_cents',p_shipping,'taxable_amount_cents',taxable,'tax_cents',tax,'total_cents',total,'shipping_policy_snapshot',to_jsonb(policy));
end$$;
revoke all on function app_private.apply_pos_shipping_tax(uuid,text,integer,jsonb)from public,anon,authenticated,service_role;

create function app_private.assert_pos_shipping_policy(p_quote jsonb)returns void
language plpgsql security definer set search_path='' as $$
declare saved jsonb;policy app_private.fulfillment_pos_shipping_tax_policies;
begin
 if coalesce((p_quote->>'shipping_cents')::integer,0)=0 then return;end if;
 select calculation->'shipping_policy_snapshot' into saved from app_private.fulfillment_pos_item_tax_snapshots where quote_id=(p_quote->>'id')::uuid;
 select * into policy from app_private.fulfillment_pos_shipping_tax_policies where client_tenant_id=(p_quote->>'client_tenant_id')::uuid and region=p_quote->>'region' for share nowait;
 if policy.client_tenant_id is null or saved is null or saved is distinct from to_jsonb(policy) then raise exception 'pos_shipping_tax_policy_changed' using errcode='40001';end if;
exception when lock_not_available then raise exception 'pos_shipping_tax_policy_changed' using errcode='40001';end$$;
revoke all on function app_private.assert_pos_shipping_policy(jsonb)from public,anon,authenticated,service_role;
commit;
