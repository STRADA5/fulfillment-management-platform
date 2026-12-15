-- LOCAL ONLY. Separate exact hosted approval, compatibility/ACL and recovery review.
-- Protective registered-offering withdrawal, not stock/price/dispatch mutation.
begin;
create function app_private.buyer_catalog_row_json(p_row public.bulk_buyer_catalog)
returns jsonb language sql immutable security definer set search_path='' as $$
 select jsonb_build_object('id',p_row.id,'version',p_row.version,'active',p_row.active,
  'unit_price_cents',p_row.unit_price_cents,'minimum_quantity',p_row.minimum_quantity,
  'quantity_increment',p_row.quantity_increment,'maximum_quantity',p_row.maximum_quantity,
  'price_tiers',p_row.price_tiers,'pack_price_event_id',p_row.pack_price_event_id)
$$;
revoke all on function app_private.buyer_catalog_row_json(public.bulk_buyer_catalog) from public,anon,authenticated,service_role;

create function public.read_fulfillment_buyer_catalog_withdrawal_review(p_owner uuid,p_account uuid,p_variant uuid,p_batch uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.bulk_buyer_accounts; catalog public.bulk_buyer_catalog;
 pack app_private.fulfillment_variant_packs; product public.products; variant public.product_variants;
 family app_private.fulfillment_product_families; batch public.batches;
begin
 perform app_private.require_product_publication_authority(p_owner);
 if p_owner is null or p_account is null or p_variant is null or p_batch is null then
  raise exception 'fulfillment_catalog_withdrawal_input_invalid' using errcode='22023';end if;
 select * into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for share nowait;
 if account.id is null then raise exception 'fulfillment_catalog_withdrawal_scope_denied' using errcode='42501';end if;
 select * into catalog from public.bulk_buyer_catalog where tenant_id=p_owner and account_id=p_account
  and variant_id=p_variant and batch_id=p_batch for share nowait;
 select * into pack from app_private.fulfillment_variant_packs where variant_id=p_variant for key share nowait;
 select * into variant from public.product_variants where id=p_variant and tenant_id=p_owner;
 select * into product from public.products where id=pack.product_id and tenant_id=p_owner;
 select * into family from app_private.fulfillment_product_families where product_id=pack.product_id and tenant_id=p_owner;
 select * into batch from public.batches where id=p_batch and tenant_id=p_owner and variant_id=p_variant and product_id=pack.product_id for key share nowait;
 if catalog.id is null or pack.variant_id is null or variant.id is null or product.id is null or family.product_id is null
  or variant.product_id is distinct from pack.product_id or variant.sku is distinct from pack.sku or batch.id is null then
  raise exception 'fulfillment_catalog_withdrawal_scope_denied' using errcode='42501';end if;
 -- Key-share identity locks avoid a later deferred-FK wait in reverse stock
 -- order. They do not lock balances or assert stock/readiness.
 -- Identity labels are historical display evidence, never stock/readiness proof.
 -- Do not lock/read balances or require available stock, a usable source,
 -- active customer/account/product, or a currently approved sale price to HIDE it.
 perform app_private.require_product_publication_authority(p_owner);
 return jsonb_build_object('preview_only',true,'inventory_changed',false,'catalog_saved',false,'owner_tenant_id',p_owner,
  'account',jsonb_build_object('id',account.id,'name',account.name,'commercial_version',account.commercial_version,
   'active',account.active,'fulfillment_location_id',account.fulfillment_location_id),
  'product',jsonb_build_object('id',product.id,'name',product.name,'family_code',family.family_code),
  'pack',jsonb_build_object('variant_id',pack.variant_id,'sku',pack.sku,'units_per_pack',pack.units_per_pack,'inventory_only',pack.inventory_only),
  'lot',jsonb_build_object('batch_id',batch.id,'lot_number',batch.lot_number),
  'existing_catalog',app_private.buyer_catalog_row_json(catalog));
exception when lock_not_available then raise exception 'fulfillment_catalog_withdrawal_busy' using errcode='40001';
end $$;
revoke all on function public.read_fulfillment_buyer_catalog_withdrawal_review(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_catalog_withdrawal_review(uuid,uuid,uuid,uuid) to authenticated;

create function public.withdraw_fulfillment_buyer_catalog(p_owner uuid,p_account uuid,p_variant uuid,p_batch uuid,
 p_snapshot jsonb,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner); payload jsonb; replay jsonb;
 current_snapshot jsonb; terms jsonb; saved public.bulk_buyer_catalog; saved_json jsonb;
 event_id uuid:=gen_random_uuid();audit_value uuid:=gen_random_uuid();recorded timestamptz:=clock_timestamp();result jsonb;
begin
 if p_owner is null or p_account is null or p_variant is null or p_batch is null or p_snapshot is null
  or jsonb_typeof(p_snapshot)<>'object' or length(p_snapshot::text)>30000 then
  raise exception 'fulfillment_catalog_withdrawal_input_invalid' using errcode='22023';end if;
 if p_review is null or jsonb_typeof(p_review)<>'object' or
  not(p_review ?& array['reference','notes','offering_checked','effect_checked']) or
  p_review-array['reference','notes','offering_checked','effect_checked']<>'{}'::jsonb or
  jsonb_typeof(p_review->'reference') is distinct from 'string' or length(p_review->>'reference') not between 1 and 120 or
  p_review->>'reference' is distinct from btrim(p_review->>'reference') or p_review->>'reference' ~ '[[:cntrl:]]' or
  jsonb_typeof(p_review->'notes') is distinct from 'string' or length(p_review->>'notes') not between 1 and 2000 or
  p_review->>'notes' is distinct from btrim(p_review->>'notes') or
  p_review->'offering_checked' is distinct from 'true'::jsonb or p_review->'effect_checked' is distinct from 'true'::jsonb then
  raise exception 'fulfillment_catalog_withdrawal_review_required' using errcode='22023';end if;
 terms:=(p_snapshot->'existing_catalog')-array['id','version','active','pack_price_event_id'];
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'variant_id',p_variant,'batch_id',p_batch,
  'snapshot',p_snapshot,'terms',terms,'review',p_review);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'withdraw_buyer_catalog',payload);
 perform app_private.require_product_publication_authority(p_owner);
 -- Recover the original event even after later withdrawal/reactivation/holds.
 if replay is not null then return replay||jsonb_build_object('replayed',true);end if;
 perform 1 from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for update nowait;
 perform 1 from public.bulk_buyer_catalog where tenant_id=p_owner and account_id=p_account
  and variant_id=p_variant and batch_id=p_batch for update nowait;
 current_snapshot:=public.read_fulfillment_buyer_catalog_withdrawal_review(p_owner,p_account,p_variant,p_batch);
 if current_snapshot is distinct from p_snapshot then
  raise exception 'fulfillment_catalog_withdrawal_changed' using errcode='40001';end if;
 if current_snapshot->'existing_catalog'->'active' is distinct from 'true'::jsonb then
  raise exception 'fulfillment_catalog_already_withdrawn' using errcode='23514';end if;
 if (current_snapshot->'existing_catalog'->>'version')::bigint>=2147483647 then
  raise exception 'fulfillment_catalog_withdrawal_version_exhausted' using errcode='23514';end if;
 update public.bulk_buyer_catalog set active=false,version=version+1 where id=(current_snapshot->'existing_catalog'->>'id')::uuid returning * into saved;
 saved_json:=app_private.buyer_catalog_row_json(saved);
 if saved_json is distinct from (current_snapshot->'existing_catalog'||jsonb_build_object('active',false,'version',saved.version)) then
  raise exception 'fulfillment_catalog_withdrawal_changed' using errcode='40001';end if;
 insert into public.bulk_buyer_audit(id,tenant_id,actor_id,action,subject_id,created_at)
  values(audit_value,p_owner,actor,'catalog',saved.id,recorded);
 perform app_private.require_product_publication_authority(p_owner);
 result:=jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'variant_id',p_variant,'batch_id',p_batch,
  'catalog_event_id',event_id,'catalog_id',saved.id,'catalog_version',saved.version,'audit_id',audit_value,'actor_user_id',actor,
  'recorded_at',recorded,'status','buyer_catalog_withdrawn','catalog_saved',true,'operation','withdrawn',
  'snapshot',current_snapshot,'terms',terms,'catalog',saved_json,'inventory_changed',false,'pricing_settings_changed',false,
  'source_changed',false,'payment_changed',false,'orders_changed',false,'reservations_changed',false,'replayed',false);
 insert into app_private.fulfillment_buyer_catalog_events(id,owner_tenant_id,account_id,variant_id,batch_id,catalog_id,catalog_version,
  audit_id,actor_user_id,request_id,snapshot,terms,review,result,created_at)
 values(event_id,p_owner,p_account,p_variant,p_batch,saved.id,saved.version,audit_value,actor,p_request,current_snapshot,terms,p_review,result,recorded);
 return app_private.finish_fulfillment_access_request(actor,p_request,'withdraw_buyer_catalog',payload,result);
exception when lock_not_available then raise exception 'fulfillment_catalog_withdrawal_busy' using errcode='40001';
end $$;
revoke all on function public.withdraw_fulfillment_buyer_catalog(uuid,uuid,uuid,uuid,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.withdraw_fulfillment_buyer_catalog(uuid,uuid,uuid,uuid,jsonb,jsonb,uuid) to authenticated;

create function public.read_fulfillment_buyer_catalog_withdrawal_event(p_owner uuid,p_event uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare event app_private.fulfillment_buyer_catalog_events;
begin
 perform app_private.require_product_publication_authority(p_owner);
 select * into event from app_private.fulfillment_buyer_catalog_events where id=p_event and owner_tenant_id=p_owner
  and result->>'status'='buyer_catalog_withdrawn';
 if event.id is null then raise exception 'fulfillment_catalog_withdrawal_event_denied' using errcode='42501';end if;
 return to_jsonb(event);
end $$;
revoke all on function public.read_fulfillment_buyer_catalog_withdrawal_event(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_catalog_withdrawal_event(uuid,uuid) to authenticated;

-- Reuse the ONE immutable event/version stream, audit protection and deferred
-- exact before-image chain. Save -> withdraw -> reviewed save can coexist in
-- one transaction; unreviewed trailing rewrites still cannot invalidate proof.
do $withdrawal_binding$
declare definition text; target record; occurrences integer;
begin
 definition:=pg_get_functiondef('app_private.check_buyer_catalog_confirmation_binding()'::regprocedure);
 for target in select * from (values
  ('r.request_id=new.request_id and r.action=''confirm_buyer_catalog'' and r.payload=',
   'r.request_id=new.request_id and r.action=(case when new.result->>''status''=''buyer_catalog_withdrawn'' then ''withdraw_buyer_catalog'' else ''confirm_buyer_catalog'' end) and r.payload='),
  ('begin
 if not exists(select 1 from public.fulfillment_access_request_receipts',
   'begin
 if new.result->>''status''=''buyer_catalog_withdrawn'' and (
  new.result->>''operation'' is distinct from ''withdrawn'' or
  new.snapshot->''existing_catalog''->''active'' is distinct from ''true''::jsonb or
  new.result->''catalog'' is distinct from (new.snapshot->''existing_catalog''||jsonb_build_object(''active'',false,''version'',new.catalog_version)) or
  new.terms is distinct from ((new.snapshot->''existing_catalog'')-array[''id'',''version'',''active'',''pack_price_event_id'']) or
  new.result->''orders_changed'' is distinct from ''false''::jsonb or new.result->''reservations_changed'' is distinct from ''false''::jsonb) then
  raise exception ''fulfillment_catalog_confirmation_audit_required'' using errcode=''23514'';end if;
 if not exists(select 1 from public.fulfillment_access_request_receipts')
 ) changes(needle,replacement) loop
  occurrences:=(length(definition)-length(replace(definition,target.needle,'')))/length(target.needle);
  if occurrences<>1 then raise exception 'fulfillment_catalog_withdrawal_binding_source_changed';end if;
  definition:=replace(definition,target.needle,target.replacement);
 end loop;
 execute definition;
end $withdrawal_binding$;
commit;
