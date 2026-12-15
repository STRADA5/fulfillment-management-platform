-- Local read-only acceptance seam for canonical order conversion. This does
-- not publish catalog rows, release output, create orders or grant access.
begin;
create function app_private.read_shared_stock_order_handoff_plan(p_account uuid,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare account public.bulk_buyer_accounts:=app_private.lock_customer_order_intent_account(p_account);
  actor uuid:=app_private.require_customer_portal_actor(); saved app_private.shared_stock_checkout_requests;
  current_review jsonb; line jsonb; chosen record; selected_lines jsonb:='[]'; portal text;
begin
  select * into saved from app_private.shared_stock_checkout_requests where account_id=p_account and request_id=p_request and actor_id=actor;
  if saved.request_id is null then raise exception 'shared_stock_original_request_required' using errcode='23514'; end if;
  current_review:=app_private.read_shared_stock_checkout_review(p_account,saved.review->'selection');
  if current_review is distinct from saved.review then raise exception 'shared_stock_original_terms_changed' using errcode='40001'; end if;
  -- Stabilize both ancestors and the produced lots. The read must never let
  -- an old review trump a newer recall, hold, expiry or missing lot proof.
  perform 1 from public.batches where id in (
    select s.batch_id from app_private.shared_stock_checkout_request_holds h join app_private.shared_stock_assembly_sources s on s.hold_id=h.hold_id
      where h.account_id=p_account and h.request_id=p_request
    union select o.batch_id from app_private.shared_stock_checkout_request_holds h join app_private.shared_stock_assembly_outputs o on o.hold_id=h.hold_id
      where h.account_id=p_account and h.request_id=p_request) order by id for share nowait;
  if exists(select 1 from app_private.shared_stock_checkout_request_holds h
    left join app_private.shared_stock_assembly_quality_reviews q on q.hold_id=h.hold_id
    where h.account_id=p_account and h.request_id=p_request and q.hold_id is null) then
    raise exception 'shared_stock_handoff_quality_required' using errcode='23514'; end if;
  if exists(select 1 from app_private.shared_stock_checkout_request_holds h
    join app_private.shared_stock_assembly_sources s on s.hold_id=h.hold_id
    join app_private.shared_stock_assembly_completions c on c.hold_id=h.hold_id join public.batches b on b.id=s.batch_id
    where h.account_id=p_account and h.request_id=p_request and (b.status not in ('available','depleted') or b.deleted_at is not null or
      b.expires_at is distinct from s.expires_on or b.expires_at<=current_date or
      (c.result->'source_safety_generations'->>s.batch_id::text)::bigint is distinct from
      coalesce((select max(e.generation) from app_private.fulfillment_repack_parent_safety_events e where e.batch_id=s.batch_id),0))) then
    raise exception 'shared_stock_handoff_ancestor_hold' using errcode='23514'; end if;
  for line in select value from jsonb_array_elements(saved.review->'lines') loop
    select o.batch_id,o.packages,o.size,b.status,b.quantity_received,b.quantity_available,b.expires_at,b.deleted_at,
      (q.inspection->'outputs_counted'->>o.batch_id::text)::integer as inspected_packages,
      (c.result->>'output_expiry')::date as reviewed_expiry into strict chosen
    from app_private.shared_stock_checkout_request_holds h join app_private.shared_stock_assembly_outputs o on o.hold_id=h.hold_id
    join app_private.shared_stock_assembly_completions c on c.hold_id=h.hold_id
    join app_private.shared_stock_assembly_quality_reviews q on q.hold_id=h.hold_id join public.batches b on b.id=o.batch_id
    where h.account_id=p_account and h.request_id=p_request and o.variant_id=(line->>'variant_id')::uuid;
    if chosen.status<>'quarantined' or chosen.deleted_at is not null or chosen.quantity_available<>0 or
      chosen.expires_at is distinct from chosen.reviewed_expiry or chosen.expires_at<=current_date or
      (chosen.packages,chosen.size,chosen.inspected_packages,chosen.quantity_received) is distinct from
      ((line->>'quantity')::integer,(line->>'size')::integer,(line->>'quantity')::integer,(line->>'quantity')::integer) then
      raise exception 'shared_stock_handoff_output_changed' using errcode='23514'; end if;
    selected_lines:=selected_lines||jsonb_build_array(jsonb_build_object('batch_id',chosen.batch_id,'variant_id',line->'variant_id','quantity',line->'quantity'));
  end loop;
  select slug into portal from public.bulk_buyer_portals where tenant_id=account.tenant_id and enabled for share nowait;
  if portal is null then raise exception 'shared_stock_checkout_policy_required' using errcode='23514'; end if;
  perform app_private.require_buyer_commerce_account(account);
  return jsonb_build_object('request_id',p_request,'account_id',p_account,'preview_only',true,'order_ready',false,
    'canonical_input',jsonb_build_object('lines',selected_lines,'expected_total',saved.review->'total_cents','notes',null,'portal',portal));
exception when no_data_found or too_many_rows then raise exception 'shared_stock_handoff_output_unavailable' using errcode='23514';
when lock_not_available then raise exception 'shared_stock_checkout_busy' using errcode='40001';
end $$;
revoke all on function app_private.read_shared_stock_order_handoff_plan(uuid,uuid) from public,anon,authenticated,service_role;
commit;
