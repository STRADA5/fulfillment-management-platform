-- Review existing approved account prices against released warehouse lots.
-- This does not create accounts, memberships, orders, stock or payment records.
begin;
create table app_private.fulfillment_buyer_catalog_sync_events(
 id uuid primary key default gen_random_uuid(),owner_id uuid not null references public.tenants(id),
 account_id uuid not null references public.bulk_buyer_accounts(id),actor_id uuid not null references auth.users(id),
 request_id uuid not null,snapshot jsonb not null,result jsonb not null,created_at timestamptz not null default clock_timestamp(),unique(actor_id,request_id)
);
alter table app_private.fulfillment_buyer_catalog_sync_events enable row level security;
revoke all on app_private.fulfillment_buyer_catalog_sync_events from public,anon,authenticated,service_role;
create trigger protect_fulfillment_buyer_catalog_sync_events before update or delete on app_private.fulfillment_buyer_catalog_sync_events
 for each row execute function app_private.reject_fulfillment_immutable_change();
create function public.read_fulfillment_buyer_catalog_sync(p_owner uuid,p_account uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner);account public.bulk_buyer_accounts;
 source record;review jsonb;items jsonb:='[]';blocked jsonb:='[]';
begin
 select * into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for share nowait;
 if account.id is null or not account.active or account.fulfillment_location_id is null then
  raise exception 'buyer_catalog_sync_account_unavailable'using errcode='42501';end if;
 for source in select distinct b.id batch_id,b.variant_id,p.name from public.batches b
  join public.products p on p.id=b.product_id and p.tenant_id=p_owner and p.status='active'and p.public_visible and p.deleted_at is null
  join public.product_variants v on v.id=b.variant_id and v.tenant_id=p_owner and v.status='active'and v.public_visible and v.deleted_at is null
  join app_private.fulfillment_variant_packs pack on pack.variant_id=v.id and not pack.inventory_only
  join public.fulfillment_stock_balances balance on balance.batch_id=b.id and balance.stock_owner_tenant_id=p_owner
   and balance.location_id=account.fulfillment_location_id and balance.quantity_on_hand>0
  where b.tenant_id=p_owner and b.deleted_at is null and b.status='available'and b.quantity_available>0
   and app_private.fulfillment_sale_pack_allowed(p_owner,b.variant_id)
   and b.expires_at>current_date order by b.id
 loop
  begin
   review:=public.read_fulfillment_buyer_catalog_review(p_owner,p_account,source.variant_id,source.batch_id);
   items:=items||jsonb_build_array(review);
  exception when check_violation then
   blocked:=blocked||jsonb_build_array(jsonb_build_object('product_name',source.name,'batch_id',source.batch_id,'variant_id',source.variant_id));
  end;
 end loop;
 perform app_private.require_product_publication_authority(p_owner);
 return jsonb_build_object('owner_id',p_owner,'actor_id',actor,'account_id',account.id,'account_name',account.name,
  'pricing_tier',account.pricing_tier,'items',items,'blocked',blocked);
exception when lock_not_available then raise exception 'buyer_catalog_sync_busy'using errcode='40001';end $$;
revoke all on function public.read_fulfillment_buyer_catalog_sync(uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_catalog_sync(uuid,uuid)to authenticated;
create function public.confirm_fulfillment_buyer_catalog_sync(p_owner uuid,p_account uuid,p_expected jsonb,p_request uuid,p_reference text,p_reviewed boolean)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner);current_review jsonb;payload jsonb;previous jsonb;
 entry jsonb;terms jsonb;saved jsonb;results jsonb:='[]';result jsonb;reference text:=btrim(p_reference);i integer:=0;
begin
 if p_request is null or p_reviewed is distinct from true or p_expected is null or length(p_expected::text)>2000000
  or reference is null or length(reference)not between 1 and 120 or reference~'[[:cntrl:]]'then
  raise exception 'buyer_catalog_sync_review_invalid'using errcode='22023';end if;
 payload:=jsonb_build_object('owner_id',p_owner,'account_id',p_account,'expected',p_expected,'reference',reference);
 previous:=app_private.begin_fulfillment_access_request(actor,p_request,'buyer_catalog_sync',payload);
 if previous is not null then return previous;end if;
 perform 1 from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for update nowait;
 current_review:=public.read_fulfillment_buyer_catalog_sync(p_owner,p_account);
 if current_review is distinct from p_expected then raise exception 'buyer_catalog_sync_changed'using errcode='40001';end if;
 if jsonb_array_length(current_review->'blocked')>0 then raise exception 'buyer_catalog_sync_blocked'using errcode='23514';end if;
 for entry in select value from jsonb_array_elements(current_review->'items')loop
  i:=i+1;terms:=(entry->'pricing'->'approved_pack_terms')-array['price_event_id','pricing_tier'];
  if terms is null or terms='null'::jsonb then raise exception 'buyer_catalog_sync_approved_prices_required'using errcode='23514';end if;
  terms:=terms||jsonb_build_object('price_tiers','[]'::jsonb);
  saved:=public.confirm_fulfillment_buyer_catalog(p_owner,p_account,(entry->'pack'->>'variant_id')::uuid,
   (entry->'lot'->>'batch_id')::uuid,entry,terms,jsonb_build_object('reference',reference,
    'notes','Reviewed current registered package prices and released warehouse lots; no account, stock or payment change.',
    'account_source_checked',true,'pack_lot_checked',true,'prices_checked',true),md5(p_request::text||':'||i::text)::uuid);
  results:=results||jsonb_build_array(jsonb_build_object('catalog_id',saved->'catalog_id','catalog_event_id',saved->'catalog_event_id'));
 end loop;
 result:=jsonb_build_object('owner_id',p_owner,'account_id',p_account,'actor_id',actor,'request_id',p_request,'saved_count',i,'catalog',results,'inventory_changed',false,'payment_changed',false);
 insert into app_private.fulfillment_buyer_catalog_sync_events(owner_id,account_id,actor_id,request_id,snapshot,result)values(p_owner,p_account,actor,p_request,current_review,result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'buyer_catalog_sync',payload,result);
exception when lock_not_available then raise exception 'buyer_catalog_sync_busy'using errcode='40001';end $$;
revoke all on function public.confirm_fulfillment_buyer_catalog_sync(uuid,uuid,jsonb,uuid,text,boolean)from public,anon,authenticated,service_role;
grant execute on function public.confirm_fulfillment_buyer_catalog_sync(uuid,uuid,jsonb,uuid,text,boolean)to authenticated;
create function public.read_fulfillment_buyer_catalog_sync_result(p_owner uuid,p_account uuid,p_request uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner);result jsonb;begin
 select e.result into result from app_private.fulfillment_buyer_catalog_sync_events e where e.owner_id=p_owner and e.account_id=p_account and e.actor_id=actor and e.request_id=p_request;
 return result;end $$;
revoke all on function public.read_fulfillment_buyer_catalog_sync_result(uuid,uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_catalog_sync_result(uuid,uuid,uuid)to authenticated;
commit;
