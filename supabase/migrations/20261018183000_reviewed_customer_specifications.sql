-- LOCAL ONLY. Separate hosted installation/backup/ACL approval is required.
-- No old publication/source approval is inferred, backfilled or rewritten.
begin;

create function app_private.customer_product_specification_fields(p_owner uuid,p_variant uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select coalesce((select jsonb_build_object('customer_specification',jsonb_build_object(
   'text',s.specification->>'text','publication_event_id',e.id))
  from public.product_variants v
  join app_private.fulfillment_product_specifications s on s.product_id=v.product_id and s.tenant_id=v.tenant_id
  join app_private.fulfillment_product_publication_events e on e.product_id=s.product_id and e.owner_tenant_id=s.tenant_id
  where v.id=p_variant and v.tenant_id=p_owner and e.snapshot->'specification'=s.specification
   and e.review->'specification_checked'='true'::jsonb and e.review->>'specification_visibility'='customer'
   and e.result->>'specification_visibility'='customer' and e.result->'snapshot'=e.snapshot),'{}'::jsonb)
$fn$;
revoke all on function app_private.customer_product_specification_fields(uuid,uuid) from public,anon,authenticated,service_role;

do $adapters$
declare target record; definition text; occurrences integer;
begin
 for target in select * from (values
 ('app_private.product_publication_snapshot(uuid,uuid,boolean)',
 $old1$'product_updated_at',to_char(product.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'packs',packs);$old1$,
 $new1$'product_updated_at',to_char(product.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'packs',packs)||
   coalesce((select jsonb_build_object('specification',s.specification) from app_private.fulfillment_product_specifications s
    where s.product_id=p_product and s.tenant_id=p_owner),'{}'::jsonb);$new1$),
 ('public.mark_fulfillment_product_catalog_ready(uuid,uuid,jsonb,jsonb,uuid)',
 $old2$p_review-array['reference','notes','identity_checked','prices_checked','compliance_checked']<>'{}'::jsonb$old2$,
 $new2$p_review-array['reference','notes','identity_checked','prices_checked','compliance_checked','specification_checked','specification_visibility']<>'{}'::jsonb$new2$),
 ('public.mark_fulfillment_product_catalog_ready(uuid,uuid,jsonb,jsonb,uuid)',
 $old3$ payload:=jsonb_build_object('owner_tenant_id',p_owner,'product_id',p_product,'snapshot',p_snapshot,'review',p_review);$old3$,
 $new3$ if p_snapshot ? 'specification' then
  if not app_private.valid_fulfillment_product_specification(p_snapshot->'specification') or
   p_review->'specification_checked' is distinct from 'true'::jsonb or
   jsonb_typeof(p_review->'specification_visibility') is distinct from 'string' or
   p_review->>'specification_visibility' not in('staff_only','customer') then
   raise exception 'fulfillment_publication_specification_review_required' using errcode='22023';end if;
 elsif p_review ?| array['specification_checked','specification_visibility'] then
  raise exception 'fulfillment_publication_specification_review_required' using errcode='22023';
 end if;
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'product_id',p_product,'snapshot',p_snapshot,'review',p_review);$new3$),
 ('public.mark_fulfillment_product_catalog_ready(uuid,uuid,jsonb,jsonb,uuid)',
 $old4$'snapshot',current_snapshot,'inventory_changed',false,'catalog_assigned',false,'pricing_settings_changed',false,'replayed',false);$old4$,
 $new4$'snapshot',current_snapshot,'inventory_changed',false,'catalog_assigned',false,'pricing_settings_changed',false,'replayed',false)||
  case when current_snapshot ? 'specification' then jsonb_build_object('specification_visibility',p_review->>'specification_visibility') else '{}'::jsonb end;$new4$),
 ('app_private.check_product_publication_binding()',
 $old5$ return null;$old5$,
 $new5$ if new.snapshot ? 'specification' then
  if not exists(select 1 from app_private.fulfillment_product_specifications s where s.product_id=new.product_id
    and s.tenant_id=new.owner_tenant_id and s.specification=new.snapshot->'specification') or
   new.review->'specification_checked' is distinct from 'true'::jsonb or
   new.review->>'specification_visibility' is null or new.review->>'specification_visibility' not in('staff_only','customer') or
   new.result->'specification_visibility' is distinct from new.review->'specification_visibility' then
   raise exception 'fulfillment_publication_specification_binding_required' using errcode='23514';end if;
 elsif new.review ?| array['specification_checked','specification_visibility'] or new.result ? 'specification_visibility' then
  raise exception 'fulfillment_publication_specification_binding_required' using errcode='23514';
 end if;
 return null;$new5$),
 ('public.read_bulk_buyer_portal(text,uuid)',
 $old6$select jsonb_agg(to_jsonb(item) order by item.product_name, item.variant_name, item.batch_id)$old6$,
 $new6$select jsonb_agg(to_jsonb(item)||app_private.customer_product_specification_fields(account.tenant_id,item.variant_id)
       order by item.product_name, item.variant_name, item.batch_id)$new6$),
 ('public.register_customer_order_intent(uuid,uuid,jsonb)',
 $old7$'product_name',item->>'product_name','variant_name',item->>'variant_name','sku',item->'sku'));$old7$,
 $new7$'product_name',item->>'product_name','variant_name',item->>'variant_name','sku',item->'sku')||
     case when item ? 'customer_specification' then jsonb_build_object('customer_specification',item->'customer_specification') else '{}'::jsonb end);$new7$),
 ('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)',
 $old8$'pack_price_event_id',pack_terms->>'price_event_id','pricing_tier',account.pricing_tier) else '{}'::jsonb end));$old8$,
 $new8$'pack_price_event_id',pack_terms->>'price_event_id','pricing_tier',account.pricing_tier) else '{}'::jsonb end)||
      app_private.customer_product_specification_fields(account.tenant_id,catalog_row.variant_id));$new8$),
 ('app_private.customer_intent_submission_matches(app_private.customer_order_intents,app_private.customer_order_confirmations)',
 $old9$and i.payload=jsonb_build_object('lines',c.payload->'input_lines','expected_total',c.payload->'expected_total','notes',c.payload->'notes','portal',c.payload->'portal')$old9$,
 $new9$and i.payload=jsonb_build_object('lines',c.payload->'input_lines','expected_total',c.payload->'expected_total','notes',c.payload->'notes','portal',c.payload->'portal')
  and not exists(select 1 from jsonb_array_elements(i.labels) label where not exists(
   select 1 from jsonb_array_elements(c.payload->'lines') line where lower(line->>'variant_id')=lower(label->>'variant_id') and lower(line->>'batch_id')=lower(label->>'batch_id')
    and line->'customer_specification' is not distinct from label->'customer_specification'))$new9$)
 ) as edits(signature,old_text,new_text) loop
  definition:=pg_get_functiondef(target.signature::regprocedure);
  occurrences:=(length(definition)-length(replace(definition,target.old_text,'')))/length(target.old_text);
  if occurrences<>1 then raise exception 'reviewed_specification_source_drift: %',target.signature;end if;
  execute replace(definition,target.old_text,target.new_text);
 end loop;
end $adapters$;
commit;
