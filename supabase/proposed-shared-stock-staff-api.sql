-- Unpromoted operator surface. Uses the installed roles and private operations.
begin;
create function app_shared_stock_api.staff(p_owner uuid,p_account uuid,p_request uuid,p_hold uuid,p_operation text,p_action uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor(); account public.bulk_buyer_accounts;
  work app_private.shared_stock_assembly_holds; completion app_private.shared_stock_assembly_completions;
  inspection app_private.shared_stock_assembly_quality_reviews; saved app_private.shared_stock_checkout_requests;
  lots jsonb; manifest jsonb; phase text; approved boolean; assignment_reference text;
  candidate record;
begin
  if p_operation in ('assignment','assign') then
    perform app_private.require_product_publication_authority(p_owner);
  elsif p_operation not in ('work','complete','inspect') or p_operation is null then
    raise exception 'shared_stock_staff_operation_invalid' using errcode='22023';
  end if;
  select * into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for share nowait;
  select * into saved from app_private.shared_stock_checkout_requests where account_id=p_account and request_id=p_request;
  if account.id is null or saved.request_id is null then raise exception 'shared_stock_staff_request_denied' using errcode='42501'; end if;

  if p_operation in ('assignment','assign') then
    select jsonb_agg(jsonb_build_object('batch_id',b.id,'lot',b.lot_number,'sku',v.sku,'packages',o.packages,
      'expiry',b.expires_at,'unit_price_cents',l.value->'unit_price_cents','quality_checked',true) order by v.sku,b.id)
    into lots from app_private.shared_stock_checkout_request_holds h
      join app_private.shared_stock_assembly_quality_reviews q on q.hold_id=h.hold_id
      join app_private.shared_stock_assembly_outputs o on o.hold_id=h.hold_id
      join public.batches b on b.id=o.batch_id join public.product_variants v on v.id=o.variant_id
      join lateral jsonb_array_elements(saved.review->'lines') l on l.value->>'variant_id'=v.id::text
    where h.account_id=p_account and h.request_id=p_request;
    select count(*)=jsonb_array_length(saved.review->'lines') into approved from app_private.shared_stock_order_lot_approvals
      where account_id=p_account and request_id=p_request;
    if p_operation='assign' then
      if p_payload->'lots' is distinct from lots or lots is null or jsonb_array_length(lots)<>jsonb_array_length(saved.review->'lines') or
        p_payload->'reviewed' is distinct from 'true'::jsonb then raise exception 'shared_stock_staff_lot_review_required' using errcode='23514'; end if;
      perform app_private.approve_shared_stock_order_lots(p_owner,p_account,p_request,
        array(select (value->>'batch_id')::uuid from jsonb_array_elements(lots)),p_payload->>'reference');
      approved:=true;
    end if;
    if approved then
      select min(reference) into assignment_reference from app_private.shared_stock_order_lot_approvals
      where account_id=p_account and request_id=p_request having bool_and(actor_id=actor) and count(distinct reference)=1;
    end if;
    return jsonb_build_object('actor_id',actor,'owner_id',p_owner,'account_id',p_account,'request_id',p_request,
      'phase',case when approved then 'assigned' when lots is not null and jsonb_array_length(lots)=jsonb_array_length(saved.review->'lines') then 'assign' else 'waiting' end,
      'lots',coalesce(lots,'[]'),'assignment_reference',assignment_reference);
  end if;

  -- The request must contain a hold in the current, explicitly named scope.
  -- Discover completed inspection work for a delegate. Assembling still needs
  -- the existing stock-owner capability, including for draft work discovery.
  if p_operation='work' and p_hold is null then
    lots:='[]'::jsonb;
    for candidate in
      select h as hold,p.name as product,l.name as location
      from app_private.shared_stock_checkout_request_holds r join app_private.shared_stock_assembly_holds h on h.id=r.hold_id
      join public.products p on p.id=h.product_id join public.fulfillment_locations l on l.id=h.location_id
      where r.account_id=p_account and r.request_id=p_request and h.owner_id=p_owner
        and app_private.can_work_fulfillment_location(actor,h.location_id,array['manager','viewer'])
      order by p.name,h.id loop
      work:=candidate.hold;
      begin
        if not exists(select 1 from app_private.shared_stock_assembly_completions c where c.hold_id=work.id)
          or (app_private.lock_shared_stock_inspection_delegation(work.owner_id,work.custodian_id,work.location_id)).id is null then
          perform app_private.require_fulfillment_package_reviewer(work.owner_id,work.custodian_id,work.location_id);
        end if;
        lots:=lots||jsonb_build_array(jsonb_build_object('hold_id',work.id,'product',candidate.product,'location',candidate.location));
      exception when insufficient_privilege or check_violation then
        continue;
      end;
    end loop;
    if lots='[]'::jsonb then raise exception 'shared_stock_staff_request_denied' using errcode='42501'; end if;
    return jsonb_build_object('actor_id',actor,'owner_id',p_owner,'account_id',p_account,'request_id',p_request,'phase','choose','holds',lots);
  end if;
  select h.* into work from app_private.shared_stock_checkout_request_holds r join app_private.shared_stock_assembly_holds h on h.id=r.hold_id
    where r.account_id=p_account and r.request_id=p_request and h.id=p_hold and h.owner_id=p_owner;
  if work.id is null then raise exception 'shared_stock_staff_request_denied' using errcode='42501'; end if;
  if p_operation='complete' or (p_operation='work' and (
    not exists(select 1 from app_private.shared_stock_assembly_completions c where c.hold_id=work.id)
    or (app_private.lock_shared_stock_inspection_delegation(work.owner_id,work.custodian_id,work.location_id)).id is null)) then
    perform app_private.require_fulfillment_package_reviewer(work.owner_id,work.custodian_id,work.location_id);
  end if;
  if p_operation='complete' then perform app_private.complete_shared_stock_assembly(work.id,p_payload,p_action);
  elsif p_operation='inspect' then perform app_private.review_shared_stock_assembly_quality(work.id,p_payload,p_action); end if;
  select * into completion from app_private.shared_stock_assembly_completions where hold_id=work.id;
  select * into inspection from app_private.shared_stock_assembly_quality_reviews where hold_id=work.id;
  if inspection.hold_id is not null then phase:='inspected';
  elsif completion.hold_id is not null then phase:=case when completion.actor_id=actor then 'independent_review_needed' else 'inspect' end;
  elsif exists(select 1 from app_private.shared_stock_assembly_releases where hold_id=work.id) then phase:='closed';
  else phase:='assemble'; manifest:=app_private.read_shared_stock_assembly_manifest(work.id); end if;
  return jsonb_build_object('actor_id',actor,'owner_id',p_owner,'account_id',p_account,'request_id',p_request,'hold_id',work.id,
    'phase',phase,'manifest',manifest,'completion',completion.result,'completion_key',case when completion.actor_id=actor then completion.request_id end,
    'inspection_key',case when inspection.actor_id=actor then inspection.request_id end,
    'completion_review',case when completion.actor_id=actor then completion.review end,
    'inspection_review',case when inspection.actor_id=actor then inspection.inspection end);
exception when lock_not_available then raise exception 'shared_stock_checkout_busy' using errcode='40001';
end $$;
revoke all on function app_shared_stock_api.staff(uuid,uuid,uuid,uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function app_shared_stock_api.staff(uuid,uuid,uuid,uuid,text,uuid,jsonb) to authenticated;
create function public.shared_stock_staff(p_owner uuid,p_account uuid,p_request uuid,p_hold uuid,p_operation text,p_action uuid,p_payload jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select app_shared_stock_api.staff(p_owner,p_account,p_request,p_hold,p_operation,p_action,p_payload);
$$;
revoke all on function public.shared_stock_staff(uuid,uuid,uuid,uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.shared_stock_staff(uuid,uuid,uuid,uuid,text,uuid,jsonb) to authenticated;

create function app_shared_stock_api.set_inspection_delegation(uuid,uuid,boolean,integer,uuid)
returns jsonb language sql security definer set search_path='' as $$
  select app_private.set_shared_stock_inspection_delegation($1,$2,$3,$4,$5);
$$;
revoke all on function app_shared_stock_api.set_inspection_delegation(uuid,uuid,boolean,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function app_shared_stock_api.set_inspection_delegation(uuid,uuid,boolean,integer,uuid) to authenticated;

create function public.set_shared_stock_inspection_delegation(
  p_owner uuid,p_assignment uuid,p_enabled boolean,p_expected_version integer,p_request uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select app_shared_stock_api.set_inspection_delegation(p_owner,p_assignment,p_enabled,p_expected_version,p_request);
$$;
revoke all on function public.set_shared_stock_inspection_delegation(uuid,uuid,boolean,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.set_shared_stock_inspection_delegation(uuid,uuid,boolean,integer,uuid) to authenticated;
commit;
