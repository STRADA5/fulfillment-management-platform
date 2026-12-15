-- ROLLBACK-ONLY TEST PROTOTYPE. Not a migration or promotion proposal.
-- The two existing private helpers retain their signatures, owner/ACL,
-- volatility and search_path. Materialization lives only within one call.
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
