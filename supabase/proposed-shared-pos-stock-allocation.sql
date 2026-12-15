-- Allocate independently inspected physical output to its original POS invoice.
-- Seller financial ownership and source warehouse ownership remain separate.
begin;
create table app_private.shared_pos_stock_allocation_events(
 sale_id uuid not null references app_private.shared_pos_sales(id),owner_id uuid not null references public.tenants(id),
 actor_id uuid not null references auth.users(id),request_id uuid not null,review jsonb not null,result jsonb not null,
 transaction_id xid8 not null,created_at timestamptz not null default clock_timestamp(),primary key(sale_id,owner_id),unique(actor_id,request_id)
);
create table app_private.shared_pos_output_allocations(
 batch_id uuid primary key references app_private.shared_stock_assembly_outputs(batch_id),sale_id uuid not null,
 owner_id uuid not null,hold_id uuid not null,packages integer not null check(packages>0),allocated_packages integer not null check(allocated_packages>=0 and allocated_packages<=packages),
 foreign key(sale_id,owner_id)references app_private.shared_pos_stock_allocation_events(sale_id,owner_id),
 foreign key(sale_id,hold_id)references app_private.shared_pos_sale_holds(sale_id,hold_id)
);
create table app_private.shared_pos_stock_operation_closures(
 sale_id uuid not null,owner_id uuid not null,primary key(sale_id,owner_id),
 foreign key(sale_id,owner_id)references app_private.shared_pos_stock_allocation_events(sale_id,owner_id)
);
create table app_private.shared_pos_sale_cancellations(
 sale_id uuid primary key references app_private.shared_pos_sales(id),actor_id uuid not null references auth.users(id),request_id uuid not null,
 reason text not null,result jsonb not null,transaction_id xid8 not null,created_at timestamptz not null default clock_timestamp(),unique(actor_id,request_id)
);
create table app_private.shared_pos_cancel_closures(sale_id uuid primary key references app_private.shared_pos_sale_cancellations(sale_id));
alter table app_private.shared_pos_stock_allocation_events enable row level security;
alter table app_private.shared_pos_output_allocations enable row level security;
alter table app_private.shared_pos_stock_operation_closures enable row level security;
alter table app_private.shared_pos_sale_cancellations enable row level security;
alter table app_private.shared_pos_cancel_closures enable row level security;
revoke all on app_private.shared_pos_stock_allocation_events,app_private.shared_pos_output_allocations,app_private.shared_pos_stock_operation_closures from public,anon,authenticated,service_role;
revoke all on app_private.shared_pos_sale_cancellations,app_private.shared_pos_cancel_closures from public,anon,authenticated,service_role;
create trigger shared_pos_stock_allocation_immutable before update or delete on app_private.shared_pos_stock_allocation_events for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_pos_output_allocation_immutable before update or delete on app_private.shared_pos_output_allocations for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_pos_stock_operation_closure_immutable before update or delete on app_private.shared_pos_stock_operation_closures for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_pos_sale_cancellation_immutable before update or delete on app_private.shared_pos_sale_cancellations for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_pos_cancel_closure_immutable before update or delete on app_private.shared_pos_cancel_closures for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.shared_pos_output_operation_allowed(p_batch uuid,p_table text,p_operation text,p_new jsonb,p_old jsonb)returns boolean
language plpgsql security invoker set search_path=''as $$
declare allocation app_private.shared_pos_output_allocations;event app_private.shared_pos_stock_allocation_events;hold app_private.shared_stock_assembly_holds;cancel app_private.shared_pos_sale_cancellations;
begin
 select *into allocation from app_private.shared_pos_output_allocations where batch_id=p_batch;
 if allocation.batch_id is null then return false;end if;
 select *into event from app_private.shared_pos_stock_allocation_events e where e.sale_id=allocation.sale_id and e.owner_id=allocation.owner_id
  and e.transaction_id=pg_current_xact_id_if_assigned()and not exists(select 1 from app_private.shared_pos_stock_operation_closures c where(c.sale_id,c.owner_id)=(e.sale_id,e.owner_id));
 if event.sale_id is null then
  select *into cancel from app_private.shared_pos_sale_cancellations c where c.sale_id=allocation.sale_id and c.transaction_id=pg_current_xact_id_if_assigned()
   and not exists(select 1 from app_private.shared_pos_cancel_closures x where x.sale_id=c.sale_id);
  if cancel.sale_id is null then return false;end if;
 end if;
 select *into hold from app_private.shared_stock_assembly_holds where id=allocation.hold_id;
 if p_operation='DELETE'or p_table not in('batches','fulfillment_stock_balances','fulfillment_stock_ledger')then
  raise exception 'shared_pos_output_operation_denied'using errcode='23514';end if;
 if p_table='batches'then
  if cancel.sale_id is not null then raise exception 'shared_pos_cancel_batch_write_denied'using errcode='23514';end if;
  if p_operation<>'UPDATE'or(p_new-array['status','quantity_available','updated_at'])is distinct from(p_old-array['status','quantity_available','updated_at'])or
   p_new->>'status'<>'depleted'or(p_new->>'quantity_available')::integer<>0 or allocation.allocated_packages<>allocation.packages then
   raise exception 'shared_pos_output_identity_changed'using errcode='23514';end if;
 else
  if (p_new->>'stock_owner_tenant_id')::uuid is distinct from hold.owner_id or(p_new->>'custodian_provider_id')::uuid is distinct from hold.custodian_id or(p_new->>'location_id')::uuid is distinct from hold.location_id then
   raise exception 'shared_pos_output_identity_changed'using errcode='23514';end if;
  if p_table='fulfillment_stock_ledger'then
   if cancel.sale_id is not null then
    if p_operation<>'INSERT'or p_new->>'event_type'<>'pos_release'or p_new->>'source_type'<>'pos_sale'or(p_new->>'source_id')::uuid is distinct from cancel.sale_id or(p_new->>'request_id')::uuid is distinct from cancel.request_id or(p_new->>'actor_user_id')::uuid is distinct from cancel.actor_id or allocation.allocated_packages<=0 or(p_new->>'quantity_delta')::integer is distinct from allocation.allocated_packages then
     raise exception 'shared_pos_cancel_ledger_denied'using errcode='23514';end if;
    return true;
   end if;
   if p_operation<>'INSERT'or(p_new->>'request_id')::uuid is distinct from event.request_id or(p_new->>'actor_user_id')::uuid is distinct from event.actor_id or not(
    (p_new->>'event_type'='opening_balance'and p_new->>'source_type'='batch'and(p_new->>'source_id')::uuid=p_batch and(p_new->>'quantity_delta')::integer=allocation.packages)or
    (p_new->>'event_type'='pos_reserve'and p_new->>'source_type'='pos_sale'and(p_new->>'source_id')::uuid=event.sale_id and allocation.allocated_packages>0 and(p_new->>'quantity_delta')::integer=-allocation.allocated_packages))then
     raise exception 'shared_pos_output_ledger_denied'using errcode='23514';end if;
  elsif(p_new->>'quantity_on_hand')::integer not in(allocation.packages,allocation.packages-allocation.allocated_packages)then
   raise exception 'shared_pos_output_balance_denied'using errcode='23514';end if;
 end if;
 return true;
end $$;
revoke all on function app_private.shared_pos_output_operation_allowed(uuid,text,text,jsonb,jsonb)from public,anon,authenticated,service_role;

create function public.read_shared_pos_allocation_review(p_sale uuid,p_owner uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_fulfillment_actor();sale app_private.shared_pos_sales;work app_private.shared_stock_assembly_holds;
 completion app_private.shared_stock_assembly_completions;quality app_private.shared_stock_assembly_quality_reviews;
 account public.bulk_buyer_accounts;approval record;output record;outputs jsonb:='[]';source_context jsonb;found_hold boolean:=false;
begin
 select *into sale from app_private.shared_pos_sales where id=p_sale for share;
 if sale.id is null then raise exception 'shared_pos_stock_request_denied'using errcode='42501';end if;
 for work in select h.*from app_private.shared_stock_assembly_holds h join app_private.shared_pos_sale_holds link on link.hold_id=h.id
  where link.sale_id=p_sale and h.owner_id=p_owner order by h.id for update of h nowait loop
  found_hold:=true;perform app_private.require_fulfillment_package_reviewer(work.owner_id,work.custodian_id,work.location_id);
  source_context:=app_private.buyer_source_target_context(work.owner_id,work.location_id);
  if work.account_id is not null then
   select *into account from public.bulk_buyer_accounts where id=work.account_id and tenant_id=work.owner_id and active and fulfillment_location_id=work.location_id for share nowait;
   if account.id is null or not exists(select 1 from app_private.client_supplier_accounts a where a.client_tenant_id=sale.client_id and a.supplier_tenant_id=work.owner_id and a.buyer_account_id=account.id and a.status='active')then
    raise exception 'shared_pos_supplier_connection_required'using errcode='42501';end if;
   -- The source operator is not impersonating the buyer. Validate current
   -- commercial records under source authority, never a substituted identity.
   perform app_private.lock_customer_access_approval_actor(work.owner_id);
   if account.pricing_tier='internal_cost'then
    perform app_private.require_internal_buyer_account(account);
    if not exists(select 1 from app_private.buyer_internal_account_bindings b where b.account_id=account.id and b.client_tenant_id=sale.client_id)then
     raise exception 'shared_pos_internal_client_mismatch'using errcode='42501';end if;
   end if;
   perform 1 from public.customers c join public.customer_addresses a on a.customer_id=c.id and a.tenant_id=c.tenant_id
    where c.id=account.customer_id and c.tenant_id=account.tenant_id and c.status='active'and c.deleted_at is null
     and a.id=account.address_id and a.deleted_at is null and a.country='US'and account.currency='USD'for share of c,a nowait;
   if not found then raise exception 'shared_pos_supplier_commercial_review_required'using errcode='23514';end if;
   perform 1 from public.bulk_buyer_portals where tenant_id=account.tenant_id and enabled for share nowait;
   if not found then raise exception 'shared_pos_supplier_commercial_review_required'using errcode='23514';end if;
   perform app_private.require_active_fulfillment_relationship(
    (select id from public.fulfillment_client_relationships where provider_id=work.custodian_id and client_tenant_id=sale.client_id and status='active'),work.custodian_id,sale.client_id,'fulfillment');
   for approval in select r.*from app_private.shared_pos_sale_hold_source_reviews l join app_private.shared_pos_source_package_reviews r on r.id=l.review_id where l.sale_id=sale.id and l.hold_id=work.id loop
    if approval.terms is distinct from app_private.shared_pos_source_package_terms(account,approval.variant_id)then raise exception 'shared_pos_source_terms_changed'using errcode='40001';end if;
   end loop;
  end if;
  select *into completion from app_private.shared_stock_assembly_completions where hold_id=work.id;
  select *into quality from app_private.shared_stock_assembly_quality_reviews where hold_id=work.id;
  if completion.hold_id is null or quality.hold_id is null or completion.actor_id=quality.actor_id or exists(select 1 from app_private.shared_stock_assembly_releases where hold_id=work.id)then
   raise exception 'shared_pos_allocation_inspection_required'using errcode='23514';end if;
  perform 1 from public.batches where id in(select batch_id from app_private.shared_stock_assembly_sources where hold_id=work.id union select batch_id from app_private.shared_stock_assembly_outputs where hold_id=work.id)order by id for share nowait;
  if exists(select 1 from app_private.shared_stock_assembly_sources s join public.batches b on b.id=s.batch_id where s.hold_id=work.id and(
   b.deleted_at is not null or b.status not in('available','depleted')or b.expires_at is distinct from s.expires_on or b.expires_at<=current_date or
   (completion.result->'source_safety_generations'->>s.batch_id::text)::bigint is distinct from coalesce((select max(e.generation)from app_private.fulfillment_repack_parent_safety_events e where e.batch_id=s.batch_id),0)))then
    raise exception 'shared_pos_allocation_parent_hold'using errcode='23514';end if;
  -- Requested output and unassigned leftovers retain their original trace.
  -- Leftovers are counted on hand but remain quarantined for separate release.
  for output in select o.*,b.lot_number,b.status,b.quantity_received,b.quantity_available,b.expires_at,b.deleted_at,b.variant_id actual_variant,b.product_id actual_product,v.sku,v.status variant_status,v.deleted_at variant_deleted,p.status product_status,p.deleted_at product_deleted
   from app_private.shared_stock_assembly_outputs o join public.batches b on b.id=o.batch_id join public.product_variants v on v.id=o.variant_id and v.tenant_id=work.owner_id join public.products p on p.id=v.product_id and p.tenant_id=v.tenant_id
   where o.hold_id=work.id order by o.batch_id loop
   if output.status<>'quarantined'or output.quantity_available<>0 or output.quantity_received<>output.packages or output.deleted_at is not null or output.expires_at<=current_date or
    output.expires_at is distinct from(completion.result->>'output_expiry')::date or output.actual_variant<>output.variant_id or output.actual_product<>work.product_id or output.variant_status<>'active'or output.product_status<>'active'or output.variant_deleted is not null or output.product_deleted is not null or
    (quality.inspection->'outputs_counted'->>output.batch_id::text)::integer is distinct from output.packages or
    exists(select 1 from public.fulfillment_stock_balances where batch_id=output.batch_id)then
     raise exception 'shared_pos_allocation_output_changed'using errcode='23514';end if;
   outputs:=outputs||jsonb_build_array(jsonb_build_object('batch_id',output.batch_id,'hold_id',work.id,'variant_id',output.variant_id,'sku',output.sku,'lot',output.lot_number,'size',output.size,'packages',output.packages,
    'allocated_packages',case when output.trace->0?'first_output_unit'then output.packages else 0 end,'expiry',output.expires_at,'custodian_id',work.custodian_id,'location_id',work.location_id));
  end loop;
  if exists(select 1 from jsonb_each(work.targets)t where(t.value::text)::integer is distinct from(select coalesce(sum((j->>'allocated_packages')::integer),0)from jsonb_array_elements(outputs)j where j->>'hold_id'=work.id::text and(j->>'size')::integer=t.key::integer))then
   raise exception 'shared_pos_allocation_quantities_changed'using errcode='23514';end if;
 end loop;
 if not found_hold then raise exception 'shared_pos_stock_request_denied'using errcode='42501';end if;
 return jsonb_build_object('sale_id',sale.id,'owner_id',p_owner,'actor_id',actor,'invoice_number',sale.invoice_number,'outputs',outputs);
exception when lock_not_available then raise exception 'shared_pos_stock_busy'using errcode='40001';
end $$;
revoke all on function public.read_shared_pos_allocation_review(uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_shared_pos_allocation_review(uuid,uuid)to authenticated;

create function public.allocate_shared_pos_stock(p_sale uuid,p_owner uuid,p_request uuid,p_review jsonb,p_reference text,p_reviewed boolean)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_fulfillment_actor();prior app_private.shared_pos_stock_allocation_events;actual jsonb;entry jsonb;result jsonb;amount integer;payload jsonb;
begin
 if p_request is null or p_reference is null or length(btrim(p_reference))not between 1 and 120 or p_reference~'[[:cntrl:]]'or p_reviewed is distinct from true then raise exception 'shared_pos_allocation_review_required'using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('shared-pos-allocation:'||p_sale::text||':'||p_owner::text,0));
 select *into prior from app_private.shared_pos_stock_allocation_events where sale_id=p_sale and owner_id=p_owner;
 payload:=jsonb_build_object('review',p_review,'reference',p_reference,'reviewed',p_reviewed);
 if prior.sale_id is not null then
  perform app_private.lock_customer_access_approval_actor(p_owner);
  if(prior.actor_id,prior.request_id,prior.review)is distinct from(actor,p_request,payload)then raise exception 'shared_pos_allocation_request_changed'using errcode='23505';end if;
  return prior.result;
 end if;
 actual:=public.read_shared_pos_allocation_review(p_sale,p_owner);
 if actual is distinct from p_review then raise exception 'shared_pos_allocation_review_changed'using errcode='40001';end if;
 result:=jsonb_build_object('sale_id',p_sale,'owner_id',p_owner,'actor_id',actor,'request_id',p_request,'reference',p_reference,'outputs',actual->'outputs','status','allocated','payment_changed',false);
 insert into app_private.shared_pos_stock_allocation_events(sale_id,owner_id,actor_id,request_id,review,result,transaction_id)values(p_sale,p_owner,actor,p_request,payload,result,pg_current_xact_id());
 for entry in select value from jsonb_array_elements(actual->'outputs')loop
  amount:=(entry->>'allocated_packages')::integer;
  insert into app_private.shared_pos_output_allocations values((entry->>'batch_id')::uuid,p_sale,p_owner,(entry->>'hold_id')::uuid,(entry->>'packages')::integer,amount);
  perform app_private.apply_fulfillment_stock_delta(p_owner,(entry->>'custodian_id')::uuid,(entry->>'location_id')::uuid,(entry->>'batch_id')::uuid,(entry->>'packages')::integer,'opening_balance','batch',(entry->>'batch_id')::uuid,p_request,actor);
  if amount>0 then
   perform app_private.apply_fulfillment_stock_delta(p_owner,(entry->>'custodian_id')::uuid,(entry->>'location_id')::uuid,(entry->>'batch_id')::uuid,-amount,'pos_reserve','pos_sale',p_sale,p_request,actor);
   update public.batches set status='depleted',quantity_available=0,updated_at=clock_timestamp()where id=(entry->>'batch_id')::uuid;
  end if;
 end loop;
 insert into app_private.shared_pos_stock_operation_closures values(p_sale,p_owner);
 return result;
exception when lock_not_available then raise exception 'shared_pos_stock_busy'using errcode='40001';
end $$;
revoke all on function public.allocate_shared_pos_stock(uuid,uuid,uuid,jsonb,text,boolean)from public,anon,authenticated,service_role;
grant execute on function public.allocate_shared_pos_stock(uuid,uuid,uuid,jsonb,text,boolean)to authenticated;

create function public.read_shared_pos_stock_allocation(p_sale uuid,p_owner uuid,p_request uuid default null)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.lock_customer_access_approval_actor(p_owner);result jsonb;
begin
 select e.result into result from app_private.shared_pos_stock_allocation_events e where e.sale_id=p_sale and e.owner_id=p_owner and(p_request is null or(e.request_id=p_request and e.actor_id=actor));
 return result;
end $$;
revoke all on function public.read_shared_pos_stock_allocation(uuid,uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_shared_pos_stock_allocation(uuid,uuid,uuid)to authenticated;

create function public.cancel_shared_pos_sale(p_client uuid,p_sale uuid,p_request uuid,p_reason text)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_company_quote_actor(p_client);sale app_private.shared_pos_sales;prior app_private.shared_pos_sale_cancellations;work app_private.shared_stock_assembly_holds;
 order_row public.orders;allocation record;result jsonb;
begin
 perform app_private.require_selling_price_staff(p_client,true);
 if p_request is null or p_reason is null or length(btrim(p_reason))not between 1 and 500 or p_reason~'[[:cntrl:]]'then raise exception 'shared_pos_cancellation_reason_required'using errcode='22023';end if;
 select *into sale from app_private.shared_pos_sales where id=p_sale and client_id=p_client for update nowait;
 if sale.id is null then raise exception 'shared_pos_sale_access_denied'using errcode='42501';end if;
 select *into prior from app_private.shared_pos_sale_cancellations where sale_id=sale.id;
 if prior.sale_id is not null then
  if(prior.actor_id,prior.request_id,prior.reason)is distinct from(actor,p_request,p_reason)then raise exception 'shared_pos_cancellation_request_changed'using errcode='23505';end if;
  return prior.result;
 end if;
 select *into order_row from public.orders where id=sale.order_id for update nowait;
 if order_row.status<>'awaiting_payment'or order_row.payment_status<>'pending'or exists(select 1 from public.payment_transactions where order_id=order_row.id)then
  raise exception 'shared_pos_cancellation_payment_review_required'using errcode='23514';end if;
 for work in select h.*from app_private.shared_stock_assembly_holds h join app_private.shared_pos_sale_holds link on link.hold_id=h.id where link.sale_id=sale.id order by h.id for update of h nowait loop
  perform app_private.require_fulfillment_package_reviewer(work.owner_id,work.custodian_id,work.location_id);
  if not exists(select 1 from app_private.shared_stock_assembly_releases where hold_id=work.id)and not exists(select 1 from app_private.shared_pos_stock_allocation_events where sale_id=sale.id and owner_id=work.owner_id)then
   raise exception 'shared_pos_cancellation_physical_review_required'using errcode='23514';end if;
 end loop;
 result:=jsonb_build_object('sale_id',sale.id,'client_id',p_client,'actor_id',actor,'request_id',p_request,'order_id',sale.order_id,'status','cancelled','reason',p_reason,'payment_changed',false,'stock_status','released_to_quarantine_or_untouched_source');
 insert into app_private.shared_pos_sale_cancellations values(sale.id,actor,p_request,p_reason,result,pg_current_xact_id(),clock_timestamp());
 for allocation in select a.*,h.custodian_id,h.location_id,b.status,b.quantity_available,b.deleted_at,s.quantity_on_hand
  from app_private.shared_pos_output_allocations a join app_private.shared_stock_assembly_holds h on h.id=a.hold_id join public.batches b on b.id=a.batch_id
  join public.fulfillment_stock_balances s on s.batch_id=b.id and s.stock_owner_tenant_id=h.owner_id and s.custodian_provider_id is not distinct from h.custodian_id and s.location_id=h.location_id
  where a.sale_id=sale.id and a.allocated_packages>0 order by a.batch_id for update of b,s nowait loop
  if allocation.status not in('depleted','quarantined','held','recalled','expired')or allocation.quantity_available<>0 or allocation.deleted_at is not null or allocation.quantity_on_hand<>0 then
   raise exception 'shared_pos_cancellation_stock_changed'using errcode='23514';end if;
  perform app_private.apply_fulfillment_stock_delta(allocation.owner_id,allocation.custodian_id,allocation.location_id,allocation.batch_id,allocation.allocated_packages,'pos_release','pos_sale',sale.id,p_request,actor);
  -- Recall/hold/expiry states are never cleared by financial cancellation.
  if allocation.status='depleted'then update public.batches set status='quarantined',updated_at=clock_timestamp()where id=allocation.batch_id;end if;
 end loop;
 update public.orders set status='cancelled',updated_at=clock_timestamp()where id=sale.order_id;
 insert into app_private.shared_pos_cancel_closures values(sale.id);
 return result;
exception when lock_not_available then raise exception 'shared_pos_sale_busy'using errcode='40001';
end $$;
revoke all on function public.cancel_shared_pos_sale(uuid,uuid,uuid,text)from public,anon,authenticated,service_role;
grant execute on function public.cancel_shared_pos_sale(uuid,uuid,uuid,text)to authenticated;

create function public.read_shared_pos_sale_state(p_client uuid,p_sale uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_company_quote_actor(p_client);sale app_private.shared_pos_sales;result jsonb;
begin
 select *into sale from app_private.shared_pos_sales where id=p_sale and client_id=p_client;
 if sale.id is null then raise exception 'shared_pos_sale_access_denied'using errcode='42501';end if;
 select jsonb_build_object('client_id',p_client,'sale_id',sale.id,'actor_id',actor,'order_id',o.id,'order_status',o.status,'payment_status',o.payment_status,
  'cancelled',exists(select 1 from app_private.shared_pos_sale_cancellations where sale_id=sale.id),
  'cancellation',(select c.result from app_private.shared_pos_sale_cancellations c where c.sale_id=sale.id),
  'stock_work',coalesce((select jsonb_agg(jsonb_build_object('hold_id',h.id,'owner_id',h.owner_id,'phase',case
    when exists(select 1 from app_private.shared_pos_sale_cancellations where sale_id=sale.id)then'closed'
    when exists(select 1 from app_private.shared_stock_assembly_releases where hold_id=h.id)then'released'
    when exists(select 1 from app_private.shared_pos_stock_allocation_events where sale_id=sale.id and owner_id=h.owner_id)then'allocated'
    when exists(select 1 from app_private.shared_stock_assembly_quality_reviews where hold_id=h.id)then'inspected'
    when exists(select 1 from app_private.shared_stock_assembly_completions where hold_id=h.id)then'awaiting_inspection'else'awaiting_assembly'end)order by h.id)
   from app_private.shared_pos_sale_holds link join app_private.shared_stock_assembly_holds h on h.id=link.hold_id where link.sale_id=sale.id),'[]'::jsonb))into result
 from public.orders o where o.id=sale.order_id and o.tenant_id=p_client;
 return result;
end $$;
revoke all on function public.read_shared_pos_sale_state(uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_shared_pos_sale_state(uuid,uuid)to authenticated;
commit;
