begin;
do $guard$begin if md5(replace(pg_get_functiondef('public.approve_shared_pos_source_packages(uuid,uuid,text,boolean,jsonb)'::regprocedure),E'\r\n',E'\n'))<>'de5ee7b57734ac7df3b90690f3e019d9'then raise exception 'source_package_policy_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.approve_shared_pos_source_packages(p_account uuid, p_request uuid, p_reference text, p_reviewed boolean, p_expected jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare account public.bulk_buyer_accounts;actor uuid;payload jsonb;prior jsonb;variant record;terms jsonb;
 approved integer:=0;unpriced integer:=0;result jsonb;
begin
 select * into account from public.bulk_buyer_accounts where id=p_account for share nowait;
 if account.id is null or not account.active then raise exception 'shared_pos_source_account_required'using errcode='42501';end if;
 actor:=app_private.lock_customer_access_approval_actor(account.tenant_id);
 perform app_private.buyer_source_target_context(account.tenant_id,account.fulfillment_location_id);
 if p_request is null or p_reviewed is distinct from true or p_reference is null or length(btrim(p_reference))not between 1 and 120 or p_reference~'[[:cntrl:]]'
 then raise exception 'shared_pos_source_business_review_required'using errcode='22023';end if;
 payload:=jsonb_build_object('account',p_account,'reference',p_reference,'reviewed',p_reviewed,'expected',p_expected);
 perform pg_advisory_xact_lock(hashtextextended('shared-pos-source:'||actor::text||':'||p_request::text,0));
 prior:=app_private.begin_fulfillment_access_request(actor,p_request,'approve_shared_pos_source_packages',payload);
 if prior is not null then return prior;end if;
 if p_expected is null or p_expected is distinct from public.read_shared_pos_source_packages(p_account)then
  raise exception 'shared_pos_source_review_changed'using errcode='40001';end if;
 for variant in select distinct v.id from public.product_variants v
  join public.products p on p.id=v.product_id and p.tenant_id=v.tenant_id
  join app_private.fulfillment_variant_packs pack on pack.variant_id=v.id and pack.product_id=p.id and pack.sku=v.sku and not pack.inventory_only
  where v.tenant_id=account.tenant_id and v.status='active'and v.public_visible and v.deleted_at is null and p.status='active'and p.deleted_at is null
   and app_private.fulfillment_sale_pack_allowed(v.tenant_id,v.id)
   and exists(select 1 from public.bulk_buyer_catalog c join public.product_variants offered on offered.id=c.variant_id and offered.tenant_id=c.tenant_id
    where c.account_id=account.id and c.tenant_id=account.tenant_id and c.active and offered.product_id=p.id)
  order by v.id loop
  if approved+unpriced>=1000 then raise exception 'shared_pos_source_package_limit'using errcode='23514';end if;
  begin terms:=app_private.shared_pos_source_package_terms(account,variant.id);
  exception when check_violation then unpriced:=unpriced+1;continue;end;
  insert into app_private.shared_pos_source_package_reviews(account_id,variant_id,owner_id,actor_id,request_id,terms,reference)
  values(account.id,variant.id,account.tenant_id,actor,md5(p_request::text||':'||variant.id::text)::uuid,terms,p_reference);
  approved:=approved+1;
 end loop;
 perform app_private.lock_customer_access_approval_actor(account.tenant_id);
 result:=jsonb_build_object('owner_id',account.tenant_id,'account_id',account.id,'actor_id',actor,'request_id',p_request,
  'approved_packages',approved,'unpriced_packages',unpriced,'prices_changed',false,'stock_changed',false,'access_granted',false,'payments_changed',false);
 return app_private.finish_fulfillment_access_request(actor,p_request,'approve_shared_pos_source_packages',payload,result);
exception when lock_not_available then raise exception 'shared_pos_source_changed'using errcode='40001';
end $function$
;
do $guard$begin if md5(replace(pg_get_functiondef('public.read_shared_pos_source_packages(uuid)'::regprocedure),E'\r\n',E'\n'))<>'51d3c8e0889f982e5cd298349f259d07'then raise exception 'source_package_policy_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.read_shared_pos_source_packages(p_account uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare account public.bulk_buyer_accounts;actor uuid;variant record;terms jsonb;items jsonb:='[]';unpriced integer:=0;
begin
 select *into account from public.bulk_buyer_accounts where id=p_account for share nowait;
 if account.id is null or not account.active then raise exception 'shared_pos_source_account_required'using errcode='42501';end if;
 actor:=app_private.lock_customer_access_approval_actor(account.tenant_id);
 perform app_private.buyer_source_target_context(account.tenant_id,account.fulfillment_location_id);
 for variant in select distinct v.id,p.name from public.product_variants v
  join public.products p on p.id=v.product_id and p.tenant_id=v.tenant_id
  join app_private.fulfillment_variant_packs pack on pack.variant_id=v.id and pack.product_id=p.id and pack.sku=v.sku and not pack.inventory_only
  where v.tenant_id=account.tenant_id and v.status='active'and v.public_visible and v.deleted_at is null and p.status='active'and p.deleted_at is null
   and app_private.fulfillment_sale_pack_allowed(v.tenant_id,v.id)
   and exists(select 1 from public.bulk_buyer_catalog c join public.product_variants offered on offered.id=c.variant_id and offered.tenant_id=c.tenant_id
    where c.account_id=account.id and c.tenant_id=account.tenant_id and c.active and offered.product_id=p.id)
  order by v.id loop
  if jsonb_array_length(items)+unpriced>=1000 then raise exception 'shared_pos_source_package_limit'using errcode='23514';end if;
  begin terms:=app_private.shared_pos_source_package_terms(account,variant.id);
  exception when check_violation then unpriced:=unpriced+1;continue;end;
  items:=items||jsonb_build_array(jsonb_build_object('name',variant.name,'terms',terms));
 end loop;
 return jsonb_build_object('owner_id',account.tenant_id,'account_id',account.id,'account_name',account.name,'actor_id',actor,
  'pricing_tier',account.pricing_tier,'items',items,'unpriced_packages',unpriced);
exception when lock_not_available then raise exception 'shared_pos_source_changed'using errcode='40001';
end $function$
;
commit;