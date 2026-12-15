-- UNPROMOTED LOCAL PROPOSAL. Not an installed migration or hosted permission.
-- One atomic DO statement: both exact predecessor bodies must match before
-- either replacement. Refuse drift/already-applied state; do not repair ACLs.
-- No cross-request cache: MATERIALIZED evidence lives within each stable call.
do $proposal$
declare before_metadata jsonb; after_metadata jsonb; target record;
begin
 for target in select * from (values
  ('app_private.effective_product_specification_fields(uuid,uuid)','2e84a6450f1157065d2fbebe8f94f08a'),
  ('app_private.customer_product_specification_fields(uuid,uuid)','69f83ec8b25853c43898ff24d5e66d91')
 ) as expected(signature,body_md5) loop
  if not exists(select 1 from pg_catalog.pg_proc p
   where p.oid=pg_catalog.to_regprocedure(target.signature)
    and pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n'))=target.body_md5
    and p.prolang=(select oid from pg_catalog.pg_language where lanname='sql')
    and p.provolatile='s' and p.prosecdef and p.proconfig=array['search_path=""']::text[]
    and not pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
    and not pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
    and not pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')) then
   raise exception 'specification_single_evaluation_predecessor_drift: %',target.signature;
  end if;
 end loop;
 select jsonb_agg(to_jsonb(p)-'prosrc' order by p.oid) into before_metadata
 from pg_catalog.pg_proc p where p.oid in(
  'app_private.effective_product_specification_fields(uuid,uuid)'::regprocedure,
  'app_private.customer_product_specification_fields(uuid,uuid)'::regprocedure);
 execute $candidate$
create or replace function app_private.effective_product_specification_fields(p_owner uuid,p_product uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 with source as materialized (select app_private.current_product_specification(p_owner,p_product) s)
 select case when s->'specification'='null'::jsonb then '{}'::jsonb else
  jsonb_build_object('specification',s->'specification')||case when s->'revision_id'='null'::jsonb then '{}'::jsonb
   else jsonb_build_object('specification_revision_id',s->'revision_id') end end
 from source
$$;

create or replace function app_private.customer_product_specification_fields(p_owner uuid,p_variant uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 with source as materialized (
  select v.id,v.product_id,v.tenant_id,app_private.effective_product_specification_fields(p_owner,v.product_id) fields
  from public.product_variants v where v.id=p_variant and v.tenant_id=p_owner
 )
 select coalesce((select jsonb_build_object('customer_specification',jsonb_build_object('text',source.fields->'specification'->>'text','publication_event_id',e.id))
  from source
  join app_private.fulfillment_product_publication_events e on e.product_id=source.product_id and e.owner_tenant_id=source.tenant_id
  where source.fields ? 'specification'
   and e.snapshot->'specification'=source.fields->'specification'
   and e.snapshot->'specification_revision_id' is not distinct from source.fields->'specification_revision_id'
   and e.review->'specification_checked'='true'::jsonb and e.review->>'specification_visibility'='customer'
   and e.result->>'specification_visibility'='customer' and e.result->'snapshot'=e.snapshot),'{}'::jsonb)
$$;
$candidate$;
 select jsonb_agg(to_jsonb(p)-'prosrc' order by p.oid) into after_metadata
 from pg_catalog.pg_proc p where p.oid in(
  'app_private.effective_product_specification_fields(uuid,uuid)'::regprocedure,
  'app_private.customer_product_specification_fields(uuid,uuid)'::regprocedure);
 if after_metadata is distinct from before_metadata then
  raise exception 'specification_single_evaluation_metadata_drift';
 end if;
end
$proposal$;
