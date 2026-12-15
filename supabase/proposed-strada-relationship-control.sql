-- Narrow authorization boundary for subsequent pause/end-relationship controls.
-- No relationship, entitlement, membership or historical record is changed here.
begin;
create function app_private.require_strada_relationship_manager(p_relationship uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();
begin
 if coalesce(auth.jwt()->>'role','')<>'authenticated' then raise exception 'strada_relationship_management_required' using errcode='42501';end if;
 -- Serialize relationship changes before taking authority locks. Do not grant
 -- authority through a company label, legacy tenant role, or platform role.
 perform 1 from public.fulfillment_client_relationships where id=p_relationship for update nowait;
 if not found then raise exception 'strada_relationship_management_required' using errcode='42501';end if;
 perform 1 from public.fulfillment_client_relationships r
 join public.fulfillment_provider_accounts p on p.id=r.provider_id and p.account_kind='internal' and p.status='active'
 join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
 join public.fulfillment_provider_members m on m.provider_id=p.id and m.user_id=actor and m.role='provider_manager' and m.status='active'
 join public.tenants t on t.id=p.operator_tenant_id and t.status='active' and t.deleted_at is null
 join auth.users u on u.id=actor and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 where r.id=p_relationship and p.operator_tenant_id='8174278e-afa5-46e7-b57a-01a1c618a182'::uuid
 for share of p,s,m,t,u nowait;
 if not found then raise exception 'strada_relationship_management_required' using errcode='42501';end if;
 return actor;
exception when lock_not_available then raise exception 'strada_relationship_management_busy' using errcode='40001';
end$$;
revoke all on function app_private.require_strada_relationship_manager(uuid) from public,anon,authenticated,service_role;

do $guard$
declare definition text;anchor text:=$a$  payload := jsonb_build_object('relationship_id', p_relationship, 'expected_version', p_expected_version);$a$;
begin
 definition:=pg_get_functiondef('public.revoke_fulfillment_client_relationship(uuid,integer,uuid)'::regprocedure);
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'relationship_revoke_source_changed';end if;
 -- Recheck before replay too: a past receipt never restores revoked authority.
 execute replace(definition,anchor,'  perform app_private.require_strada_relationship_manager(p_relationship);'||chr(10)||anchor);
end $guard$;
commit;
