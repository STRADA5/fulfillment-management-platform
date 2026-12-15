-- LOCAL ONLY. Separate exact hosted authorization/backup/ACL approval required.
-- Initial completed-work output inspection. Purchasing-first: POS, transfers,
-- re-repacking and arbitrary adjustments of released outputs remain unsupported.
begin;
create table app_private.fulfillment_repack_output_quality_events (
 id uuid primary key, batch_id uuid not null unique references app_private.fulfillment_package_repack_outputs(batch_id),
 actor_user_id uuid not null references auth.users(id), request_id uuid not null,
 decision text not null check(decision in ('hold','release')), parent_generation bigint not null check(parent_generation>=0),
 evidence jsonb not null check(jsonb_typeof(evidence)='object'), created_at timestamptz not null default clock_timestamp(),
 unique(actor_user_id,request_id)
);
alter table app_private.fulfillment_repack_output_quality_events enable row level security;
revoke all on app_private.fulfillment_repack_output_quality_events from public,anon,authenticated,service_role;
create trigger protect_fulfillment_repack_output_quality_events before update or delete on app_private.fulfillment_repack_output_quality_events
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.require_repack_output_sale_safe(p_batch uuid)
returns void language plpgsql security definer set search_path='' as $$
declare output app_private.fulfillment_package_repack_outputs; event app_private.fulfillment_package_repack_events;
 quality app_private.fulfillment_repack_output_quality_events; anchor app_private.fulfillment_repack_parent_anchors;
 parent public.batches; batch public.batches; generation_value bigint;
begin
 select * into output from app_private.fulfillment_package_repack_outputs where batch_id=p_batch;
 if not found then return; end if;
 select * into event from app_private.fulfillment_package_repack_events where id=output.event_id;
 select * into quality from app_private.fulfillment_repack_output_quality_events where batch_id=p_batch and decision='release';
 select * into anchor from app_private.fulfillment_repack_parent_anchors where event_id=event.id;
 -- Some existing checkout paths already own the child lock. Never queue on a
 -- parent behind another mutation and create a reverse-order deadlock. Retry
 -- the entire transaction if either safety lock is currently unavailable.
 begin
   select * into parent from public.batches where id=event.source_batch_id for share nowait;
   select * into batch from public.batches where id=p_batch for share nowait;
 exception when lock_not_available then raise exception 'fulfillment_output_safety_busy' using errcode='40001'; end;
 select coalesce(max(generation),0) into generation_value from app_private.fulfillment_repack_parent_safety_events where batch_id=parent.id;
 if quality.id is null or anchor.event_id is null or not anchor.history_complete_at_conversion or
   generation_value<>quality.parent_generation or generation_value<>anchor.safety_generation or
   parent.status not in ('available','depleted') or parent.deleted_at is not null or parent.expires_at is null or parent.expires_at<=current_date or
   batch.status not in ('available','depleted') or batch.deleted_at is not null or batch.expires_at is null or batch.expires_at<=current_date or
   not exists(select 1 from app_private.fulfillment_repack_work where completed_event_id=event.id and status='completed') then
   raise exception 'fulfillment_output_parent_or_quality_hold' using errcode='23514'; end if;
end $$;
revoke all on function app_private.require_repack_output_sale_safe(uuid) from public,anon,authenticated,service_role;

create or replace function app_private.guard_fulfillment_repack_output()
returns trigger language plpgsql security definer set search_path='' as $$
declare output app_private.fulfillment_package_repack_outputs; quality app_private.fulfillment_repack_output_quality_events;
 event app_private.fulfillment_package_repack_events;
begin
 if tg_table_name='batches' then
   select * into output from app_private.fulfillment_package_repack_outputs where batch_id=old.id;
 else select * into output from app_private.fulfillment_package_repack_outputs where batch_id=new.batch_id; end if;
 if output.batch_id is null then if tg_op='DELETE' then return old; end if;return new; end if;
 select * into quality from app_private.fulfillment_repack_output_quality_events where batch_id=output.batch_id and decision='release';
 if tg_table_name='batches' then
   if tg_op='DELETE' then raise exception 'fulfillment_repack_output_immutable' using errcode='42501'; end if;
   if (new.id,new.tenant_id,new.product_id,new.variant_id,new.lot_number,new.manufactured_at,new.expires_at,new.quantity_received,new.deleted_at)
     is distinct from (old.id,old.tenant_id,old.product_id,old.variant_id,old.lot_number,old.manufactured_at,old.expires_at,old.quantity_received,old.deleted_at) then
     raise exception 'fulfillment_repack_output_immutable' using errcode='42501'; end if;
   if quality.id is null then
     if new.quantity_available<>0 or new.status not in ('quarantined','held','recalled','expired','depleted') then
       raise exception 'fulfillment_repack_output_release_unavailable' using errcode='23514'; end if;
   else
     if new.quantity_available>output.package_count or
       (old.status in ('held','recalled','expired') and new.status not in ('held','recalled','expired')) or
       (old.status<>'quarantined' and new.status='quarantined') then
       raise exception 'fulfillment_repack_output_release_unavailable' using errcode='23514'; end if;
     if new.quantity_available<old.quantity_available then perform app_private.require_repack_output_sale_safe(output.batch_id); end if;
   end if;return new;
 end if;
 if quality.id is null then
   if tg_table_name='fulfillment_stock_ledger' or
     (tg_table_name='fulfillment_stock_balances' and (to_jsonb(new)->>'quantity_on_hand')::integer<>0) or
     (tg_table_name='order_inventory_reservations' and to_jsonb(new)->>'status' in ('reserved','allocated')) then
     raise exception 'fulfillment_repack_output_release_unavailable' using errcode='23514'; end if;
   return new;
 end if;
 select * into event from app_private.fulfillment_package_repack_events where id=output.event_id;
 if tg_table_name in ('fulfillment_stock_balances','fulfillment_stock_ledger') then
   if new.stock_owner_tenant_id<>event.owner_tenant_id or new.custodian_provider_id is distinct from event.custodian_provider_id or new.location_id<>event.location_id then
     raise exception 'fulfillment_repack_output_source_immutable' using errcode='23514'; end if;
 end if;
 if tg_table_name='fulfillment_stock_balances' then
   if new.quantity_on_hand>output.package_count then raise exception 'fulfillment_repack_output_release_unavailable' using errcode='23514'; end if;
 elsif tg_table_name='fulfillment_stock_ledger' then
   if new.event_type='opening_balance' and new.source_type='batch' and new.source_id=output.batch_id and
     new.request_id=quality.request_id and new.actor_user_id=quality.actor_user_id and new.quantity_delta=output.package_count then return new; end if;
   if new.source_type<>'bulk_buyer_order' or not exists(select 1 from public.bulk_buyer_orders where order_id=new.source_id and tenant_id=event.owner_tenant_id) then
     raise exception 'fulfillment_repack_output_purchase_only' using errcode='23514'; end if;
   if new.event_type='bulk_order_reserve' and new.quantity_delta<0 then perform app_private.require_repack_output_sale_safe(output.batch_id);
   elsif new.event_type='bulk_order_release' and new.quantity_delta>0 and exists(select 1 from public.order_inventory_reservations
     where order_id=new.source_id and batch_id=output.batch_id and status='allocated' and quantity=new.quantity_delta) then null;
   else raise exception 'fulfillment_repack_output_purchase_only' using errcode='23514'; end if;
 elsif tg_table_name='order_inventory_reservations' and new.status in ('reserved','allocated') then
   if new.tenant_id<>event.owner_tenant_id or not exists(select 1 from public.bulk_buyer_orders where order_id=new.order_id and tenant_id=event.owner_tenant_id) then
     raise exception 'fulfillment_repack_output_purchase_only' using errcode='23514'; end if;
   perform app_private.require_repack_output_sale_safe(output.batch_id);
 end if;return new;
end $$;
revoke all on function app_private.guard_fulfillment_repack_output() from public,anon,authenticated,service_role;

create function app_private.require_repack_order_sale_safe(p_order uuid)
returns void language plpgsql security definer set search_path='' as $$
declare batch_value uuid;
begin
 for batch_value in select distinct r.batch_id from public.order_inventory_reservations r
   join app_private.fulfillment_package_repack_outputs o on o.batch_id=r.batch_id where r.order_id=p_order and r.status in ('reserved','allocated') order by r.batch_id loop
   perform app_private.require_repack_output_sale_safe(batch_value);
 end loop;
end $$;
revoke all on function app_private.require_repack_order_sale_safe(uuid) from public,anon,authenticated,service_role;
create function app_private.guard_repack_output_dispatch()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then perform app_private.require_repack_order_sale_safe(new.order_id);
 elsif new.order_id is distinct from old.order_id or new.shipped_at is distinct from old.shipped_at or
   new.carrier is distinct from old.carrier or new.tracking_number is distinct from old.tracking_number or
   (new.status='in_transit' and old.status<>'in_transit') then
   perform app_private.require_repack_order_sale_safe(old.order_id);
   perform app_private.require_repack_order_sale_safe(new.order_id);
 end if;return new;
end $$;
revoke all on function app_private.guard_repack_output_dispatch() from public,anon,authenticated,service_role;
create trigger guard_repack_output_dispatch before insert or update on public.shipments for each row execute function app_private.guard_repack_output_dispatch();
-- Reject unsupported channels at request/quote creation, not only at their
-- eventual inventory deduction (which could be after an external payment).
create function app_private.guard_repack_output_channel()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from app_private.fulfillment_package_repack_outputs where batch_id=new.batch_id or
   batch_id=(to_jsonb(new)->>'destination_batch_id')::uuid) then
   raise exception 'fulfillment_repack_output_purchase_only' using errcode='23514'; end if;
 return new;
end $$;
revoke all on function app_private.guard_repack_output_channel() from public,anon,authenticated,service_role;
create trigger guard_repack_output_transfer before insert or update on public.fulfillment_transfer_lines for each row execute function app_private.guard_repack_output_channel();
create trigger guard_repack_output_pos_quote before insert or update on public.pos_quote_lines for each row execute function app_private.guard_repack_output_channel();
create trigger guard_repack_output_pos_sale before insert or update on public.pos_sale_lines for each row execute function app_private.guard_repack_output_channel();

create function public.review_fulfillment_repack_output_quality(p_owner uuid,p_custodian uuid,p_location uuid,p_batch uuid,
 p_expected_updated_at timestamptz,p_expected_generation bigint,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
 output app_private.fulfillment_package_repack_outputs; event app_private.fulfillment_package_repack_events; batch public.batches;
 payload jsonb; previous jsonb; preview jsonb; result jsonb; event_id uuid:=gen_random_uuid(); decision_value text; qty integer:=0;
begin
 if p_batch is null or p_expected_updated_at is null or not isfinite(p_expected_updated_at) or p_expected_generation is null or p_expected_generation<0 or
   p_data is null or jsonb_typeof(p_data)<>'object' or not(p_data ?& array['decision','package_count','inspection_reference','review_notes','identity_checked','condition_checked','expiry_checked']) or
   p_data-array['decision','package_count','inspection_reference','review_notes','identity_checked','condition_checked','expiry_checked']<>'{}'::jsonb or
   jsonb_typeof(p_data->'decision')<>'string' or p_data->>'decision' not in ('hold','release') or
   jsonb_typeof(p_data->'package_count')<>'number' or p_data->>'package_count' !~ '^[1-9][0-9]{0,9}$' or
   jsonb_typeof(p_data->'inspection_reference')<>'string' or jsonb_typeof(p_data->'review_notes')<>'string' or
   jsonb_typeof(p_data->'identity_checked')<>'boolean' or jsonb_typeof(p_data->'condition_checked')<>'boolean' or jsonb_typeof(p_data->'expiry_checked')<>'boolean' then
   raise exception 'fulfillment_output_quality_input_invalid' using errcode='22023'; end if;
 if (p_data->>'package_count')::numeric>2147483647 or char_length(btrim(p_data->>'inspection_reference')) not between 1 and 120 or
   (p_data->>'inspection_reference') ~ '[[:cntrl:]]' or char_length(btrim(p_data->>'review_notes')) not between 1 and 2000 then
   raise exception 'fulfillment_output_quality_input_invalid' using errcode='22023'; end if;
 p_data:=p_data||jsonb_build_object('inspection_reference',btrim(p_data->>'inspection_reference'),'review_notes',btrim(p_data->>'review_notes'));
 decision_value:=p_data->>'decision';
 if decision_value='release' and not((p_data->>'identity_checked')::boolean and (p_data->>'condition_checked')::boolean and (p_data->>'expiry_checked')::boolean) then
   raise exception 'fulfillment_output_quality_attestation_required' using errcode='23514'; end if;
 payload:=jsonb_build_object('owner',p_owner,'custodian',p_custodian,'location',p_location,'batch',p_batch,'expected_updated_at',p_expected_updated_at,
   'expected_generation',p_expected_generation,'review',p_data);
 previous:=app_private.begin_fulfillment_access_request(actor,p_request,'review_repack_output_quality',payload);
 perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
 if previous is not null then return previous||'{"replayed":true}'::jsonb; end if;
 select * into output from app_private.fulfillment_package_repack_outputs where batch_id=p_batch;
 select * into event from app_private.fulfillment_package_repack_events where id=output.event_id and owner_tenant_id=p_owner
   and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
 if event.id is null then raise exception 'fulfillment_repack_output_unavailable' using errcode='23514'; end if;
 perform 1 from public.batches where id=event.source_batch_id for share;
 select * into batch from public.batches where id=p_batch for update;
 perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
 if exists(select 1 from app_private.fulfillment_repack_output_quality_events where batch_id=p_batch) then raise exception 'fulfillment_output_quality_already_reviewed' using errcode='23505'; end if;
 if batch.updated_at is distinct from p_expected_updated_at then raise exception 'fulfillment_output_quality_changed' using errcode='40001'; end if;
 preview:=public.read_fulfillment_repack_output_quality(p_owner,p_custodian,p_location,p_batch);
 if (preview->'parent'->>'current_safety_generation')::bigint<>p_expected_generation then raise exception 'fulfillment_output_quality_changed' using errcode='40001'; end if;
 if batch.status<>'quarantined' or batch.quantity_available<>0 or batch.quantity_received<>output.package_count or (p_data->>'package_count')::integer<>output.package_count or
   exists(select 1 from public.fulfillment_stock_balances where batch_id=p_batch) or exists(select 1 from public.fulfillment_stock_ledger where batch_id=p_batch) or
   exists(select 1 from public.order_inventory_reservations where batch_id=p_batch) then raise exception 'fulfillment_output_quality_initial_only' using errcode='23514'; end if;
 if decision_value='release' then
   if preview->'blockers' is distinct from '["quality_release_not_implemented"]'::jsonb then raise exception 'fulfillment_output_quality_blocked' using errcode='23514'; end if;
   qty:=output.package_count;
 end if;
 result:=jsonb_build_object('quality_event_id',event_id,'batch_id',p_batch,'repack_event_id',event.id,'owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,
   'location_id',p_location,'variant_id',output.variant_id,'sku',output.sku,'units_per_pack',output.units_per_pack,'package_count',output.package_count,'item_count',output.item_count,
   'parent_generation',p_expected_generation::text,'decision',decision_value,'batch_status_at_review',case when decision_value='release' then 'available' else 'held' end,
   'quantity_available_at_review',qty,'source_quantity_at_review',qty,'inspection_reference',p_data->>'inspection_reference','review_notes',p_data->>'review_notes','replayed',false);
 insert into app_private.fulfillment_repack_output_quality_events(id,batch_id,actor_user_id,request_id,decision,parent_generation,evidence)
   values(event_id,p_batch,actor,p_request,decision_value,p_expected_generation,jsonb_build_object('before_batch',to_jsonb(batch),'preview',preview,'review',p_data,'result',result));
 update public.batches set status=case when decision_value='release' then 'available' else 'held' end,quantity_available=qty,updated_at=clock_timestamp() where id=p_batch;
 if decision_value='release' then perform app_private.apply_fulfillment_stock_delta(p_owner,p_custodian,p_location,p_batch,qty,'opening_balance','batch',p_batch,p_request,actor); end if;
 perform app_private.finish_fulfillment_access_request(actor,p_request,'review_repack_output_quality',payload,result);return result;
end $$;
revoke all on function public.review_fulfillment_repack_output_quality(uuid,uuid,uuid,uuid,timestamptz,bigint,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.review_fulfillment_repack_output_quality(uuid,uuid,uuid,uuid,timestamptz,bigint,jsonb,uuid) to authenticated;

create function public.read_fulfillment_repack_output_quality_v2(p_owner uuid,p_custodian uuid,p_location uuid,p_batch uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare data jsonb; quality app_private.fulfillment_repack_output_quality_events;
begin
 data:=public.read_fulfillment_repack_output_quality(p_owner,p_custodian,p_location,p_batch);
 select * into quality from app_private.fulfillment_repack_output_quality_events where batch_id=p_batch;
 return data||jsonb_build_object('quality_release_supported',true,'blockers',(data->'blockers')-'quality_release_not_implemented',
   'parent_generation',(data->'parent'->>'current_safety_generation'),'review',case when quality.id is null then null else
   jsonb_build_object('quality_event_id',quality.id,'decision',quality.decision,'actor_user_id',quality.actor_user_id,'reviewed_at',quality.created_at,'result',quality.evidence->'result') end);
end $$;
revoke all on function public.read_fulfillment_repack_output_quality_v2(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_repack_output_quality_v2(uuid,uuid,uuid,uuid) to authenticated;

create function app_private.verify_repack_output_quality()
returns trigger language plpgsql security definer set search_path='' as $$
declare output app_private.fulfillment_package_repack_outputs; event app_private.fulfillment_package_repack_events; batch public.batches; expected_qty integer;
begin
 select * into output from app_private.fulfillment_package_repack_outputs where batch_id=new.batch_id;
 select * into event from app_private.fulfillment_package_repack_events where id=output.event_id;
 select * into batch from public.batches where id=new.batch_id;
 if new.evidence->'result'->>'quality_event_id' is distinct from new.id::text or
   new.evidence->'result'->>'batch_id' is distinct from new.batch_id::text or
   new.evidence->'result'->>'decision' is distinct from new.decision or
   new.evidence->'result'->>'sku' is distinct from output.sku or
   new.evidence->'result'->>'package_count' is distinct from output.package_count::text or
   new.evidence->'before_batch'->>'status' is distinct from 'quarantined' or
   new.evidence->'before_batch'->>'quantity_available' is distinct from '0' or
   not exists(select 1 from public.fulfillment_access_request_receipts where actor_user_id=new.actor_user_id and request_id=new.request_id
     and action='review_repack_output_quality' and result=new.evidence->'result') then
   raise exception 'fulfillment_output_quality_unbound' using errcode='23514'; end if;
 if new.decision='release' then
   if not exists(select 1 from app_private.fulfillment_repack_parent_anchors where event_id=event.id and history_complete_at_conversion
       and safety_generation=new.parent_generation) or
     not exists(select 1 from public.fulfillment_stock_ledger where batch_id=new.batch_id and event_type='opening_balance' and source_type='batch'
       and source_id=new.batch_id and quantity_delta=output.package_count and actor_user_id=new.actor_user_id and request_id=new.request_id
       and stock_owner_tenant_id=event.owner_tenant_id and custodian_provider_id is not distinct from event.custodian_provider_id and location_id=event.location_id) then
     raise exception 'fulfillment_output_quality_unbound' using errcode='23514'; end if;
   select quantity_on_hand into expected_qty from public.fulfillment_stock_balances where batch_id=new.batch_id and stock_owner_tenant_id=event.owner_tenant_id
     and custodian_provider_id is not distinct from event.custodian_provider_id and location_id=event.location_id;
   if expected_qty is null or expected_qty<>batch.quantity_available or expected_qty<>(select sum(quantity_delta) from public.fulfillment_stock_ledger where batch_id=new.batch_id) then
     raise exception 'fulfillment_output_quality_unbound' using errcode='23514'; end if;
 elsif batch.quantity_available<>0 or exists(select 1 from public.fulfillment_stock_ledger where batch_id=new.batch_id) or
   exists(select 1 from public.fulfillment_stock_balances where batch_id=new.batch_id) then
   raise exception 'fulfillment_output_quality_unbound' using errcode='23514'; end if;
 return null;
end $$;
revoke all on function app_private.verify_repack_output_quality() from public,anon,authenticated,service_role;
create constraint trigger verify_repack_output_quality after insert on app_private.fulfillment_repack_output_quality_events
 deferrable initially deferred for each row execute function app_private.verify_repack_output_quality();
create or replace function public.read_fulfillment_packing_sheet(p_tenant uuid,p_order uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare workspace jsonb; item public.orders;
begin
  workspace := app_private.require_fulfillment_workspace(p_tenant);
  select o.* into item from public.orders o where o.id=p_order and o.tenant_id=p_tenant and o.deleted_at is null
    and (exists(select 1 from public.bulk_buyer_orders b where b.order_id=o.id and b.tenant_id=p_tenant)
      or exists(select 1 from public.pos_sales s where s.order_id=o.id and s.client_tenant_id=p_tenant));
  if item.id is null then raise exception 'fulfillment_order_not_found' using errcode='42501'; end if;
  if item.payment_status <> 'paid' or item.compliance_hold or item.status in ('cancelled','refunded') then
    raise exception 'fulfillment_order_not_released' using errcode='23514';
  end if;
  perform app_private.require_repack_order_sale_safe(p_order);
  return jsonb_build_object(
    'workspace',workspace,'order_id',item.id,'order_number',item.order_number,'created_at',item.created_at,
    'status',item.status,'shipping_address',item.shipping_address,
    'submitted_by_code',(select code from public.fulfillment_user_codes where user_id=coalesce(
      (select requested_by from public.bulk_buyer_orders where order_id=p_order and tenant_id=p_tenant),
      (select actor_user_id from public.pos_sales where order_id=p_order and client_tenant_id=p_tenant))),
    'items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',i.id,'name',i.product_name,'sku',i.sku,'quantity',i.quantity,
      'lots',coalesce((select jsonb_agg(jsonb_build_object('lot_number',b.lot_number,'quantity',r.quantity,
        'status',b.status,'expires_at',b.expires_at,'needs_review',b.status <> 'available' or coalesce(b.expires_at < (now() at time zone 'UTC')::date,false)) order by b.expires_at nulls last,b.id)
        from public.order_inventory_reservations r join public.batches b on b.id=r.batch_id and b.tenant_id=p_tenant
        where r.tenant_id=p_tenant and r.order_id=p_order and r.order_item_id=i.id and r.status in ('reserved','allocated') and b.deleted_at is null),'[]'::jsonb)
    ) order by i.created_at,i.id) from public.order_items i where i.order_id=p_order and i.tenant_id=p_tenant),'[]'::jsonb),
    'shipments',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'carrier',s.carrier,'tracking_number',s.tracking_number,'status',s.status,'shipped_at',s.shipped_at) order by s.created_at,s.id)
      from public.shipments s where s.order_id=p_order and s.tenant_id=p_tenant and s.deleted_at is null),'[]'::jsonb)
  );
end $$;

-- Bounded manager queue; a row is not a release authorization. The detail and
-- mutation RPCs independently recheck current authority, safety and counts.
create function public.list_fulfillment_repack_output_quality(p_owner uuid,p_custodian uuid,p_location uuid,
 p_before_time timestamptz default null,p_before_batch uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare data jsonb;
begin
 perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
 if (p_before_time is null)<>(p_before_batch is null) or p_before_time is not null and not isfinite(p_before_time) then
   raise exception 'fulfillment_output_quality_cursor_invalid' using errcode='22023'; end if;
 select coalesce(jsonb_agg(row order by created_at desc,batch_id desc),'[]'::jsonb) into data from (
   select e.created_at,o.batch_id,jsonb_build_object('batch_id',o.batch_id,'repack_event_id',e.id,'created_at',e.created_at,
     'sku',o.sku,'units_per_pack',o.units_per_pack,'package_count',o.package_count,'status',b.status,
     'review_decision',q.decision,'operation_reference',e.operation_reference) as row
   from app_private.fulfillment_package_repack_outputs o join app_private.fulfillment_package_repack_events e on e.id=o.event_id
   join public.batches b on b.id=o.batch_id left join app_private.fulfillment_repack_output_quality_events q on q.batch_id=o.batch_id
   where e.owner_tenant_id=p_owner and e.custodian_provider_id is not distinct from p_custodian and e.location_id=p_location
     and (p_before_time is null or (e.created_at,o.batch_id)<(p_before_time,p_before_batch))
   order by e.created_at desc,o.batch_id desc limit 51
 ) page;
 perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
 return jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
   'items',case when jsonb_array_length(data)>50 then data-50 else data end,'has_more',jsonb_array_length(data)>50);
end $$;
revoke all on function public.list_fulfillment_repack_output_quality(uuid,uuid,uuid,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_fulfillment_repack_output_quality(uuid,uuid,uuid,timestamptz,uuid) to authenticated;
commit;
