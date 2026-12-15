-- LOCAL ONLY. New exact hosted approval, compatibility/ACL and recovery review.
-- Customer listing reuses the real repack sale guard. No stock or catalog writes.
begin;
create function app_private.buyer_catalog_repack_lot_visible(p_batch uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_batch is null then return false;end if;
 perform app_private.require_repack_output_sale_safe(p_batch);
 -- Original/legacy lots retain their existing catalog eligibility checks.
 return true;
exception
 when check_violation then
  if sqlerrm='fulfillment_output_parent_or_quality_hold' then return false;end if;
  raise;
 when serialization_failure then
  if sqlerrm='fulfillment_output_safety_busy' then return false;end if;
  raise;
end $$;
revoke all on function app_private.buyer_catalog_repack_lot_visible(uuid) from public,anon,authenticated,service_role;

do $buyer_safety_adapter$
declare definition text; needle text; replacement text; occurrences integer;
begin
 definition:=pg_get_functiondef('public.read_bulk_buyer_portal(text,uuid)'::regprocedure);
 needle:='where catalog.account_id = account.id and catalog.tenant_id = portal.tenant_id and catalog.active';
 occurrences:=(length(definition)-length(replace(definition,needle,'')))/length(needle);
 if occurrences<>1 or position('buyer_catalog_repack_lot_visible' in definition)>0 then
  raise exception 'fulfillment_buyer_catalog_safety_source_changed';end if;
 -- CASE bounds helper evaluation to the authorized selected account even if
 -- the planner reorders other predicates. No foreign lot is locked/inspected.
 replacement:=needle||$filter$
          and case when catalog.account_id=account.id and catalog.tenant_id=portal.tenant_id and catalog.active
            then app_private.buyer_catalog_repack_lot_visible(catalog.batch_id) else false end$filter$;
 execute replace(definition,needle,replacement);
end $buyer_safety_adapter$;
commit;
