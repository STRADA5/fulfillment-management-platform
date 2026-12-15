-- Reviewed append-only supplier-lot corrections for unused quarantined receipts.
-- Original receipts, physical quantities, expiry and stock ledgers stay intact.
begin;
create table app_private.fulfillment_receipt_traceability_corrections(
 id uuid primary key default gen_random_uuid(),
 receipt_id uuid not null references app_private.fulfillment_package_receipts(id),
 version integer not null check(version>0),
 actor_id uuid not null references auth.users(id),request_id uuid not null,
 supplier_lot_number text not null check(length(supplier_lot_number)between 1 and 120),
 payload jsonb not null,result jsonb not null,created_at timestamptz not null default clock_timestamp(),
 unique(receipt_id,version),unique(actor_id,request_id)
);
alter table app_private.fulfillment_receipt_traceability_corrections enable row level security;
revoke all on app_private.fulfillment_receipt_traceability_corrections from public,anon,authenticated,service_role;
create trigger protect_fulfillment_receipt_traceability_corrections before update or delete
 on app_private.fulfillment_receipt_traceability_corrections for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.fulfillment_effective_supplier_lot(p_receipt uuid)returns text
language sql stable security invoker set search_path=''as $$
 select coalesce((select c.supplier_lot_number from app_private.fulfillment_receipt_traceability_corrections c
  where c.receipt_id=r.id order by c.version desc limit 1),r.supplier_lot_number)
 from app_private.fulfillment_package_receipts r where r.id=p_receipt
$$;
revoke all on function app_private.fulfillment_effective_supplier_lot(uuid)from public,anon,authenticated,service_role;

create function public.read_fulfillment_receipt_traceability(p_owner uuid,p_custodian uuid,p_location uuid,p_receipt uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
 r app_private.fulfillment_package_receipts;b public.batches;c app_private.fulfillment_receipt_traceability_corrections;
begin
 select * into r from app_private.fulfillment_package_receipts where id=p_receipt and owner_tenant_id=p_owner
  and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
 if not found then raise exception 'receipt_traceability_unavailable'using errcode='42501';end if;
 select * into strict b from public.batches where id=r.batch_id for share;
 perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
 select * into c from app_private.fulfillment_receipt_traceability_corrections where receipt_id=r.id order by version desc limit 1;
 return jsonb_build_object('actor_id',actor,'owner_id',p_owner,'custodian_id',p_custodian,'location_id',p_location,
  'receipt_id',r.id,'batch_id',b.id,'variant_id',r.variant_id,'sku',r.sku,'package_count',r.package_count,
  'units_per_pack',r.units_per_pack,'expires_at',r.expires_at,'internal_batch_reference',b.lot_number,
  'original_supplier_lot',r.supplier_lot_number,'supplier_lot',coalesce(c.supplier_lot_number,r.supplier_lot_number),
  'version',coalesce(c.version,0),'batch_updated_at',b.updated_at,
  'eligible',b.tenant_id=p_owner and b.variant_id=r.variant_id and b.status='quarantined'and b.quantity_available=0
   and b.quantity_received=r.package_count and b.deleted_at is null
   and not exists(select 1 from app_private.fulfillment_package_quality_events where receipt_id=r.id)
   and not exists(select 1 from public.fulfillment_stock_ledger where batch_id=b.id)
   and not exists(select 1 from public.fulfillment_stock_balances where batch_id=b.id)
   and not exists(select 1 from public.order_inventory_reservations where batch_id=b.id),
  'last_correction',case when c.id is null then null else c.result end);
end $$;
revoke all on function public.read_fulfillment_receipt_traceability(uuid,uuid,uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_receipt_traceability(uuid,uuid,uuid,uuid)to authenticated;

create function public.correct_fulfillment_receipt_supplier_lot(p_owner uuid,p_custodian uuid,p_location uuid,p_receipt uuid,
 p_expected jsonb,p_lot text,p_reference text,p_reason text,p_request uuid,p_reviewed boolean)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
 r app_private.fulfillment_package_receipts;b public.batches;current_review jsonb;payload jsonb;previous jsonb;result jsonb;
 correction uuid:=gen_random_uuid();lot text:=btrim(p_lot);reference text:=btrim(p_reference);reason text:=btrim(p_reason);
 next_stamp timestamptz;
begin
 if p_reviewed is distinct from true or p_expected is null or jsonb_typeof(p_expected)<>'object' or p_request is null
  or lot is null or length(lot)not between 1 and 120 or lot~'[[:cntrl:]]'
  or reference is null or length(reference)not between 1 and 120 or reference~'[[:cntrl:]]'
  or reason is null or length(reason)not between 1 and 2000 then
  raise exception 'receipt_traceability_input_invalid'using errcode='22023';end if;
 payload:=jsonb_build_object('owner_id',p_owner,'custodian_id',p_custodian,'location_id',p_location,'receipt_id',p_receipt,
  'expected',p_expected,'supplier_lot',lot,'reference',reference,'reason',reason);
 previous:=app_private.begin_fulfillment_access_request(actor,p_request,'correct_receipt_supplier_lot',payload);
 perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
 if previous is not null then return previous;end if;
 select * into r from app_private.fulfillment_package_receipts where id=p_receipt and owner_tenant_id=p_owner
  and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
 if not found then raise exception 'receipt_traceability_unavailable'using errcode='42501';end if;
 select * into strict b from public.batches where id=r.batch_id for update;
 current_review:=public.read_fulfillment_receipt_traceability(p_owner,p_custodian,p_location,p_receipt);
 if current_review is distinct from p_expected then raise exception 'receipt_traceability_changed'using errcode='40001';end if;
 if current_review->>'eligible' is distinct from 'true' or lot=current_review->>'supplier_lot' then
  raise exception 'receipt_traceability_unused_quarantine_required'using errcode='23514';end if;
 next_stamp:=clock_timestamp();
 result:=jsonb_build_object('correction_id',correction,'receipt_id',r.id,'batch_id',b.id,'actor_id',actor,'request_id',p_request,
  'owner_id',p_owner,'custodian_id',p_custodian,'location_id',p_location,'version',(current_review->>'version')::integer+1,
  'old_supplier_lot',current_review->>'supplier_lot','supplier_lot',lot,'reference',reference,'reason',reason,
  'package_count',r.package_count,'units_per_pack',r.units_per_pack,'expires_at',r.expires_at,'batch_updated_at',next_stamp);
 insert into app_private.fulfillment_receipt_traceability_corrections(id,receipt_id,version,actor_id,request_id,supplier_lot_number,payload,result)
 values(correction,r.id,(current_review->>'version')::integer+1,actor,p_request,lot,payload,result);
 -- Invalidate pre-correction quality forms without altering immutable receipt
 -- identity, quantity, expiry or the stock ledger.
 update public.batches set updated_at=next_stamp where id=b.id;
 perform app_private.finish_fulfillment_access_request(actor,p_request,'correct_receipt_supplier_lot',payload,result);
 return result;
end $$;
revoke all on function public.correct_fulfillment_receipt_supplier_lot(uuid,uuid,uuid,uuid,jsonb,text,text,text,uuid,boolean)from public,anon,authenticated,service_role;
grant execute on function public.correct_fulfillment_receipt_supplier_lot(uuid,uuid,uuid,uuid,jsonb,text,text,text,uuid,boolean)to authenticated;

create function public.read_fulfillment_receipt_traceability_result(p_owner uuid,p_custodian uuid,p_location uuid,p_receipt uuid,p_request uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);result jsonb;
begin
 select c.result into result from app_private.fulfillment_receipt_traceability_corrections c
 join app_private.fulfillment_package_receipts r on r.id=c.receipt_id
 where c.actor_id=actor and c.request_id=p_request and r.id=p_receipt and r.owner_tenant_id=p_owner
  and r.custodian_provider_id is not distinct from p_custodian and r.location_id=p_location;
 return result;
end $$;
revoke all on function public.read_fulfillment_receipt_traceability_result(uuid,uuid,uuid,uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_receipt_traceability_result(uuid,uuid,uuid,uuid,uuid)to authenticated;
commit;
