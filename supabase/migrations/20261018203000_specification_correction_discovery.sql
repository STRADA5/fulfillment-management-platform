-- LOCAL ONLY. Separate exact hosted installation/backup/ACL approval required.
-- Positive own-actor history and staff current-source metadata; no write API.
begin;
create index specification_correction_actor_history on app_private.fulfillment_specification_corrections
 (owner_tenant_id,product_id,actor_user_id,revision_number desc);
create function app_private.specification_correction_bound(c app_private.fulfillment_specification_corrections)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.fulfillment_access_request_receipts r
  where r.actor_user_id=c.actor_user_id and r.request_id=c.request_id and r.action='correct_draft_specification'
   and r.result=c.result and r.payload=jsonb_build_object('owner_tenant_id',c.owner_tenant_id,'product_id',c.product_id,
    'snapshot',c.before_snapshot,'specification',c.specification,'review',c.review))
  and exists(select 1 from public.fulfillment_access_audit a where a.id=c.audit_id and a.client_tenant_id=c.owner_tenant_id
   and a.actor_user_id=c.actor_user_id and a.action='draft_specification_corrected' and a.subject_id=c.id and a.created_at=c.created_at
   and a.metadata=jsonb_build_object('owner_tenant_id',c.owner_tenant_id,'product_id',c.product_id,'snapshot',c.before_snapshot,'specification',c.specification,'review',c.review))
$$;
revoke all on function app_private.specification_correction_bound(app_private.fulfillment_specification_corrections) from public,anon,authenticated,service_role;
create function public.list_fulfillment_specification_corrections(p_owner uuid,p_product uuid,p_before_version integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_catalog_writer(p_owner);items jsonb;more boolean;
begin
 if p_before_version is not null and p_before_version<1 then raise exception 'fulfillment_specification_cursor_invalid' using errcode='22023';end if;
 if not exists(select 1 from app_private.fulfillment_product_families f join public.products p on p.id=f.product_id and p.tenant_id=f.tenant_id
  where f.product_id=p_product and f.tenant_id=p_owner) then raise exception 'fulfillment_specification_history_denied' using errcode='42501';end if;
 with candidates as materialized (
  select c.* from app_private.fulfillment_specification_corrections c
   where c.owner_tenant_id=p_owner and c.product_id=p_product and c.actor_user_id=actor
    and (p_before_version is null or c.revision_number<p_before_version) and app_private.specification_correction_bound(c)
   order by c.revision_number desc limit 51
 ),page as(select * from candidates order by revision_number desc limit 50)
 select coalesce((select jsonb_agg(jsonb_build_object('revision_id',id,'request_id',request_id,'revision_number',revision_number,
  'recorded_at',to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'reference',review->>'reference') order by revision_number desc) from page),'[]'::jsonb),
  (select count(*)>50 from candidates) into items,more;
 perform app_private.require_fulfillment_catalog_writer(p_owner);
 return jsonb_build_object('owner_tenant_id',p_owner,'product_id',p_product,'actor_user_id',actor,'read_only',true,'items',items,
  'next_cursor',case when more then (items->-1)->'revision_number' else null end);
end $$;
revoke all on function public.list_fulfillment_specification_corrections(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.list_fulfillment_specification_corrections(uuid,uuid,integer) to authenticated;

-- Keep specification as the immutable original record. Expose a clearly named
-- separate current corrected version only to the existing authorized setup read.
do $adapter$
declare definition text;needle text:=$old$from app_private.fulfillment_product_specifications s where s.product_id=p.id and s.tenant_id=p_tenant),'{}'::jsonb) as data$old$;
begin
 definition:=pg_get_functiondef('public.read_fulfillment_product_setup(uuid,integer)'::regprocedure);
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then raise exception 'specification_discovery_source_drift';end if;
 execute replace(definition,needle,$new$from app_private.fulfillment_product_specifications s where s.product_id=p.id and s.tenant_id=p_tenant),'{}'::jsonb)||
   case when (app_private.current_product_specification(p_tenant,p.id)->>'version')::integer>0 then
    jsonb_build_object('specification_correction',app_private.current_product_specification(p_tenant,p.id)) else '{}'::jsonb end as data$new$);
end $adapter$;
commit;
