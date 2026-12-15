-- Record a decrease confirmed by the stock owner. Additional receipts use the
-- existing receiving and quality workflow; this cannot fabricate new stock.
begin;
create function public.read_fulfillment_stock_adjustment(p_owner uuid,p_batch uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare batch public.batches;balance public.fulfillment_stock_balances;actor uuid;pack app_private.fulfillment_variant_packs;entries integer;
begin
 select *into batch from public.batches where id=p_batch and tenant_id=p_owner and deleted_at is null for share nowait;
 select count(*)into entries from public.fulfillment_stock_balances where batch_id=p_batch and quantity_on_hand>0;
 if batch.id is null or entries<>1 then raise exception 'stock_adjustment_scope_unavailable'using errcode='23514';end if;
 select *into balance from public.fulfillment_stock_balances where batch_id=p_batch and stock_owner_tenant_id=p_owner and quantity_on_hand>0 for share nowait;
 actor:=app_private.require_fulfillment_package_reviewer(p_owner,balance.custodian_provider_id,balance.location_id);
 select *into pack from app_private.fulfillment_variant_packs where variant_id=batch.variant_id and product_id=batch.product_id;
 if pack.variant_id is null or batch.status<>'available'or batch.expires_at<=current_date or batch.quantity_available<>balance.quantity_on_hand or
  exists(select 1 from public.order_inventory_reservations where batch_id=p_batch and status in('reserved','allocated'))or
  exists(select 1 from app_private.fulfillment_repack_work where source_batch_id=p_batch and status='staged')or
  exists(select 1 from public.fulfillment_transfer_lines line join public.fulfillment_transfers t on t.id=line.transfer_id where line.batch_id=p_batch and t.status in('requested','dispatched','exception'))then
   raise exception 'stock_adjustment_current_stock_required'using errcode='23514';end if;
 return jsonb_build_object('owner_id',p_owner,'batch_id',batch.id,'actor_id',actor,'product_id',batch.product_id,
  'product_name',(select name from public.products where id=batch.product_id and tenant_id=p_owner),'variant_id',batch.variant_id,'sku',pack.sku,'units_per_pack',pack.units_per_pack,
  'location_id',balance.location_id,'custodian_id',balance.custodian_provider_id,'lot',batch.lot_number,'expiry',batch.expires_at,
  'packages_on_hand',balance.quantity_on_hand,'balance_version',balance.version,'batch_updated_at',batch.updated_at);
exception when lock_not_available then raise exception 'stock_adjustment_busy'using errcode='40001';
end $$;
revoke all on function public.read_fulfillment_stock_adjustment(uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_stock_adjustment(uuid,uuid)to authenticated;

create function public.confirm_fulfillment_stock_decrease(p_owner uuid,p_batch uuid,p_request uuid,p_expected jsonb,p_count integer,p_reason text,p_reviewed boolean)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_fulfillment_actor();actual jsonb;payload jsonb;prior jsonb;result jsonb;next_count integer;
begin
 if p_request is null or p_count is null or p_count<0 or p_reason is null or length(btrim(p_reason))not between 1 and 500 or p_reason~'[[:cntrl:]]'or p_reviewed is distinct from true or
  p_expected->>'owner_id'is distinct from p_owner::text or p_expected->>'batch_id'is distinct from p_batch::text or p_expected->>'actor_id'is distinct from actor::text then
   raise exception 'stock_adjustment_review_required'using errcode='22023';end if;
 perform app_private.require_fulfillment_package_reviewer(p_owner,(p_expected->>'custodian_id')::uuid,(p_expected->>'location_id')::uuid);
 payload:=jsonb_build_object('owner_id',p_owner,'batch_id',p_batch,'expected',p_expected,'count',p_count,'reason',p_reason,'reviewed',p_reviewed);
 prior:=app_private.begin_fulfillment_access_request(actor,p_request,'reviewed_stock_decrease',payload);if prior is not null then return prior;end if;
 perform 1 from public.batches where id=p_batch and tenant_id=p_owner for update nowait;
 perform 1 from public.fulfillment_stock_balances where batch_id=p_batch order by id for update nowait;
 actual:=public.read_fulfillment_stock_adjustment(p_owner,p_batch);
 if actual is distinct from p_expected then raise exception 'stock_adjustment_review_changed'using errcode='40001';end if;
 if p_count>=(actual->>'packages_on_hand')::integer then raise exception 'stock_adjustment_decrease_required'using errcode='23514';end if;
 next_count:=app_private.apply_fulfillment_stock_delta(p_owner,(actual->>'custodian_id')::uuid,(actual->>'location_id')::uuid,p_batch,
  p_count-(actual->>'packages_on_hand')::integer,'discrepancy_adjustment','reconciliation',p_request,p_request,actor);
 if next_count<>p_count then raise exception 'stock_adjustment_count_changed'using errcode='40001';end if;
 update public.batches set quantity_available=p_count,status=case when p_count=0 then'depleted'else'available'end,updated_at=clock_timestamp()where id=p_batch and tenant_id=p_owner;
 result:=jsonb_build_object('owner_id',p_owner,'batch_id',p_batch,'actor_id',actor,'request_id',p_request,'before_packages',actual->'packages_on_hand','after_packages',p_count,'units_per_pack',actual->'units_per_pack','reason',p_reason,'payment_changed',false);
 return app_private.finish_fulfillment_access_request(actor,p_request,'reviewed_stock_decrease',payload,result);
exception when lock_not_available then raise exception 'stock_adjustment_busy'using errcode='40001';
end $$;
revoke all on function public.confirm_fulfillment_stock_decrease(uuid,uuid,uuid,jsonb,integer,text,boolean)from public,anon,authenticated,service_role;
grant execute on function public.confirm_fulfillment_stock_decrease(uuid,uuid,uuid,jsonb,integer,text,boolean)to authenticated;

create function public.read_fulfillment_stock_decrease(p_owner uuid,p_batch uuid,p_request uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_fulfillment_actor();result jsonb;payload jsonb;
begin
 select r.result,r.payload into result,payload from public.fulfillment_access_request_receipts r where r.actor_user_id=actor and r.request_id=p_request and r.action='reviewed_stock_decrease'and r.payload->>'owner_id'=p_owner::text and r.payload->>'batch_id'=p_batch::text;
 if result is not null then perform app_private.require_fulfillment_package_reviewer(p_owner,(payload->'expected'->>'custodian_id')::uuid,(payload->'expected'->>'location_id')::uuid);end if;
 return result;
end $$;
revoke all on function public.read_fulfillment_stock_decrease(uuid,uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_stock_decrease(uuid,uuid,uuid)to authenticated;
commit;
