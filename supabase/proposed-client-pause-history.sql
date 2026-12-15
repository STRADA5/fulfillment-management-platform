-- Strada retains bounded, read-only records for its own relationship after
-- pause/revocation. Unrelated consumer sales and other providers are excluded.
begin;
create function public.read_strada_client_history(p_relationship uuid,p_before timestamptz default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.fulfillment_client_relationships;begin
 perform app_private.require_strada_relationship_manager(p_relationship);
 select * into r from public.fulfillment_client_relationships where id=p_relationship;
 return jsonb_build_object('relationship_id',r.id,'relationship_status',r.status,
  'events',coalesce((select jsonb_agg(to_jsonb(e) order by e.recorded_at desc,e.id) from(select id,operation,reason,verification,recorded_at from app_private.strada_client_control_events where relationship_id=r.id order by recorded_at desc,id limit 50)e),'[]'::jsonb),
  'orders',coalesce((select jsonb_agg(to_jsonb(o) order by o.created_at desc,o.order_id) from(
   select x.id order_id,x.order_number,x.created_at,x.status,x.payment_status,x.currency,x.total_cents
   from public.orders x where x.deleted_at is null and (p_before is null or x.created_at<p_before)
   and exists(select 1 from public.fulfillment_linked_orders l where l.relationship_id=r.id and l.provider_id=r.provider_id and l.client_tenant_id=r.client_tenant_id and x.id in(l.retail_order_id,l.wholesale_order_id))
   order by x.created_at desc,x.id limit 50)o),'[]'::jsonb),
  'records_preserved',true,'read_only',true);
end$$;
create function public.read_strada_historical_invoice(p_relationship uuid,p_order uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.fulfillment_client_relationships;result jsonb;begin
 perform app_private.require_strada_relationship_manager(p_relationship);
 select * into r from public.fulfillment_client_relationships where id=p_relationship;
 if not exists(select 1 from public.fulfillment_linked_orders l where l.relationship_id=r.id and l.provider_id=r.provider_id and l.client_tenant_id=r.client_tenant_id and p_order in(l.retail_order_id,l.wholesale_order_id)) then raise exception 'historical_invoice_access_denied' using errcode='42501';end if;
 select jsonb_build_object('state','issued','invoice_number',i.invoice_number,'issued_at',i.issued_at,'snapshot',i.snapshot,'read_only',true) into result from app_private.fulfillment_order_invoices i where i.order_id=p_order;
 return coalesce(result,jsonb_build_object('state','not_issued','read_only',true));
end$$;
revoke all on function public.read_strada_client_history(uuid,timestamptz),public.read_strada_historical_invoice(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_strada_client_history(uuid,timestamptz),public.read_strada_historical_invoice(uuid,uuid) to authenticated;
commit;
