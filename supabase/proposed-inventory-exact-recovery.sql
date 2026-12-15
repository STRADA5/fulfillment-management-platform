-- Recovery proves the original full reviewed payload, not merely equal counts.
begin;
create function public.read_fulfillment_buyer_catalog_sync_exact_result(p_owner uuid,p_account uuid,p_request uuid,p_expected jsonb,p_reference text)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner);result jsonb;begin
 select e.result into result from app_private.fulfillment_buyer_catalog_sync_events e
 join public.fulfillment_access_request_receipts r on r.actor_user_id=e.actor_id and r.request_id=e.request_id and r.action='buyer_catalog_sync'
 where e.owner_id=p_owner and e.account_id=p_account and e.actor_id=actor and e.request_id=p_request
  and e.snapshot=p_expected and r.payload->'expected'=p_expected and r.payload->>'reference'=p_reference
  and r.payload->>'owner_id'=p_owner::text and r.payload->>'account_id'=p_account::text;
 return result;end $$;
revoke all on function public.read_fulfillment_buyer_catalog_sync_exact_result(uuid,uuid,uuid,jsonb,text)from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_catalog_sync_exact_result(uuid,uuid,uuid,jsonb,text)to authenticated;

create function public.read_shared_stock_price_identity_exact_result(p_client uuid,p_request uuid,p_expected jsonb,p_reference text)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_shared_stock_price_manager(p_client);result jsonb;begin
 select r.result into result from app_private.shared_stock_price_identity_reviews r
 where r.client_id=p_client and r.actor_id=actor and r.request_id=p_request and r.snapshot=p_expected and r.reference=p_reference;
 return result;end $$;
revoke all on function public.read_shared_stock_price_identity_exact_result(uuid,uuid,jsonb,text)from public,anon,authenticated,service_role;
grant execute on function public.read_shared_stock_price_identity_exact_result(uuid,uuid,jsonb,text)to authenticated;

create function public.read_fulfillment_receipt_traceability_exact_result(p_owner uuid,p_custodian uuid,p_location uuid,p_receipt uuid,p_request uuid,p_expected jsonb,p_lot text,p_reference text,p_reason text)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);result jsonb;begin
 select c.result into result from app_private.fulfillment_receipt_traceability_corrections c
 join app_private.fulfillment_package_receipts r on r.id=c.receipt_id
 where c.actor_id=actor and c.request_id=p_request and r.id=p_receipt and r.owner_tenant_id=p_owner
  and r.custodian_provider_id is not distinct from p_custodian and r.location_id=p_location
  and c.payload=jsonb_build_object('owner_id',p_owner,'custodian_id',p_custodian,'location_id',p_location,'receipt_id',p_receipt,
   'expected',p_expected,'supplier_lot',p_lot,'reference',p_reference,'reason',p_reason);
 return result;end $$;
revoke all on function public.read_fulfillment_receipt_traceability_exact_result(uuid,uuid,uuid,uuid,uuid,jsonb,text,text,text)from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_receipt_traceability_exact_result(uuid,uuid,uuid,uuid,uuid,jsonb,text,text,text)to authenticated;
commit;
