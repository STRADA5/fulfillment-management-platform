-- Warehouse work for the shared POS lane. Reuses real assembly, independent
-- inspection and untouched-release routines. Does not certify physical work,
-- release quarantined output, collect payment or make a supplier purchase.
begin;
create function public.shared_pos_stock_work(p_sale uuid,p_owner uuid,p_hold uuid,p_operation text,p_action uuid default null,p_payload jsonb default null)
returns jsonb language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_fulfillment_actor();sale app_private.shared_pos_sales;
 work app_private.shared_stock_assembly_holds;completion app_private.shared_stock_assembly_completions;
 inspection app_private.shared_stock_assembly_quality_reviews;released app_private.shared_stock_assembly_releases;
 phase text;manifest jsonb;delegation app_private.shared_stock_inspection_delegations;allocation jsonb;
begin
 if p_operation is null or p_operation not in('work','complete','inspect','release')then
  raise exception 'shared_pos_stock_operation_invalid'using errcode='22023';end if;
 select s.*into sale from app_private.shared_pos_sales s join app_private.shared_pos_sale_holds link on link.sale_id=s.id
  join app_private.shared_stock_assembly_holds h on h.id=link.hold_id
  where s.id=p_sale and h.id=p_hold and h.owner_id=p_owner for share of s;
 select h.*into work from app_private.shared_stock_assembly_holds h where h.id=p_hold and h.owner_id=p_owner for update nowait;
 if sale.id is null or work.id is null then raise exception 'shared_pos_stock_request_denied'using errcode='42501';end if;
 select *into completion from app_private.shared_stock_assembly_completions where hold_id=work.id;
 -- Inspection delegates are limited to their existing location and to completed
 -- work. They never gain source-stock, source-price or assembly authority.
 delegation:=app_private.lock_shared_stock_inspection_delegation(work.owner_id,work.custodian_id,work.location_id);
 if p_operation in('complete','release')or completion.hold_id is null or delegation.id is null then
  perform app_private.require_fulfillment_package_reviewer(work.owner_id,work.custodian_id,work.location_id);
 end if;
 if p_operation='complete'then perform app_private.complete_shared_stock_assembly(work.id,p_payload,p_action);
 elsif p_operation='inspect'then perform app_private.review_shared_stock_assembly_quality(work.id,p_payload,p_action);
 elsif p_operation='release'then perform app_private.release_untouched_shared_stock_hold(work.id,p_payload,p_action);end if;
 select *into completion from app_private.shared_stock_assembly_completions where hold_id=work.id;
 select *into inspection from app_private.shared_stock_assembly_quality_reviews where hold_id=work.id;
 select *into released from app_private.shared_stock_assembly_releases where hold_id=work.id;
 select e.result into allocation from app_private.shared_pos_stock_allocation_events e where e.sale_id=sale.id and e.owner_id=p_owner;
 if allocation is not null then phase:='allocated';
 elsif released.hold_id is not null then phase:='closed';
 elsif inspection.hold_id is not null then phase:='inspected';
 elsif completion.hold_id is not null then phase:=case when completion.actor_id=actor then'independent_review_needed'else'inspect'end;
 else phase:='assemble';manifest:=app_private.read_shared_stock_assembly_manifest(work.id);end if;
 return jsonb_build_object('actor_id',actor,'owner_id',p_owner,'account_id',work.account_id,'request_id',sale.request_id,
  'sale_id',sale.id,'invoice_number',sale.invoice_number,'hold_id',work.id,'phase',phase,'manifest',manifest,'completion',completion.result,
  'completion_key',case when completion.actor_id=actor then completion.request_id end,
  'inspection_key',case when inspection.actor_id=actor then inspection.request_id end,
  'release_key',case when released.actor_id=actor then released.request_id end,
  'completion_review',case when completion.actor_id=actor then completion.review end,
  'inspection_review',case when inspection.actor_id=actor then inspection.inspection end,
  'release_review',case when released.actor_id=actor then released.inspection end,'allocation',allocation);
exception when lock_not_available then raise exception 'shared_pos_stock_busy'using errcode='40001';
end $$;
revoke all on function public.shared_pos_stock_work(uuid,uuid,uuid,text,uuid,jsonb)from public,anon,authenticated,service_role;
grant execute on function public.shared_pos_stock_work(uuid,uuid,uuid,text,uuid,jsonb)to authenticated;

create function public.list_shared_pos_stock_work(p_owner uuid default null)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_fulfillment_actor();candidate record;work jsonb;items jsonb:='[]';
begin
 for candidate in select s.id sale_id,s.invoice_number,h.id hold_id,h.owner_id,p.name product,l.name location
  from app_private.shared_pos_sales s join app_private.shared_pos_sale_holds link on link.sale_id=s.id
  join app_private.shared_stock_assembly_holds h on h.id=link.hold_id
  join public.products p on p.id=h.product_id join public.fulfillment_locations l on l.id=h.location_id
  where(p_owner is null or h.owner_id=p_owner)
   and app_private.can_work_fulfillment_location(actor,h.location_id,array['manager','viewer'])
   and not exists(select 1 from app_private.shared_stock_assembly_releases r where r.hold_id=h.id)
   and not exists(select 1 from app_private.shared_pos_stock_allocation_events e where e.sale_id=s.id and e.owner_id=h.owner_id)
  order by h.created_at desc,h.id desc loop
  begin work:=public.shared_pos_stock_work(candidate.sale_id,candidate.owner_id,candidate.hold_id,'work');
  exception when insufficient_privilege or check_violation then continue;end;
  items:=items||jsonb_build_array(to_jsonb(candidate)||jsonb_build_object('phase',work->>'phase'));
  exit when jsonb_array_length(items)>=50;
 end loop;
 return jsonb_build_object('actor_id',actor,'owner_id',p_owner,'items',items);
end $$;
revoke all on function public.list_shared_pos_stock_work(uuid)from public,anon,authenticated,service_role;
grant execute on function public.list_shared_pos_stock_work(uuid)to authenticated;
commit;
