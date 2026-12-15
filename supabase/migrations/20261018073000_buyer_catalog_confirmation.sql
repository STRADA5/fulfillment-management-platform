-- LOCAL ONLY. Separate exact hosted approval, backup/restore and ACL review.
-- Reviewed registered-pack catalog create/update. No stock, account, price
-- approval, payment or provider mutation. Existing legacy RPCs are unchanged.
begin;
create table app_private.fulfillment_buyer_catalog_events (
 id uuid primary key, owner_tenant_id uuid not null references public.tenants(id),
 account_id uuid not null references public.bulk_buyer_accounts(id),
 variant_id uuid not null references app_private.fulfillment_variant_packs(variant_id),
 batch_id uuid not null references public.batches(id), catalog_id uuid not null references public.bulk_buyer_catalog(id),
 catalog_version integer not null check(catalog_version>0),
 audit_id uuid not null unique references public.bulk_buyer_audit(id),
 actor_user_id uuid not null references auth.users(id), request_id uuid not null,
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 terms jsonb not null check(jsonb_typeof(terms)='object'), review jsonb not null check(jsonb_typeof(review)='object'),
 result jsonb not null check(jsonb_typeof(result)='object'), created_at timestamptz not null,
 unique(actor_user_id,request_id),unique(catalog_id,catalog_version)
);
alter table app_private.fulfillment_buyer_catalog_events enable row level security;
revoke all on app_private.fulfillment_buyer_catalog_events from public,anon,authenticated,service_role;
create trigger protect_fulfillment_buyer_catalog_events before update or delete on app_private.fulfillment_buyer_catalog_events
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.valid_reviewed_buyer_catalog_terms(p_terms jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare field text; item jsonb; last_threshold integer:=0; last_price integer; threshold_value integer;
 price_value integer; minimum_value integer; increment_value integer; maximum_value integer; first_valid integer;
begin
 if p_terms is null or jsonb_typeof(p_terms)<>'object' or
  not(p_terms ?& array['unit_price_cents','minimum_quantity','quantity_increment','maximum_quantity','price_tiers']) or
  p_terms-array['unit_price_cents','minimum_quantity','quantity_increment','maximum_quantity','price_tiers']<>'{}'::jsonb or
  jsonb_typeof(p_terms->'price_tiers') is distinct from 'array' then return false;end if;
 if jsonb_array_length(p_terms->'price_tiers')>20 then return false;end if;
 foreach field in array array['unit_price_cents','minimum_quantity','quantity_increment','maximum_quantity'] loop
  if jsonb_typeof(p_terms->field) is distinct from 'number' or (p_terms->>field)!~'^[1-9][0-9]{0,8}$' then return false;end if;
  if (p_terms->>field)::bigint>(case when field='unit_price_cents' then 100000000 else 100000 end) then return false;end if;
 end loop;
 minimum_value:=(p_terms->>'minimum_quantity')::integer;increment_value:=(p_terms->>'quantity_increment')::integer;
 maximum_value:=(p_terms->>'maximum_quantity')::integer;last_price:=(p_terms->>'unit_price_cents')::integer;
 if minimum_value>maximum_value then return false;end if;
 for item in select value from jsonb_array_elements(p_terms->'price_tiers') loop
  if jsonb_typeof(item)<>'object' or not(item ?& array['minimum_quantity','unit_price_cents']) or
   item-array['minimum_quantity','unit_price_cents']<>'{}'::jsonb then return false;end if;
  foreach field in array array['minimum_quantity','unit_price_cents'] loop
   if jsonb_typeof(item->field) is distinct from 'number' or (item->>field)!~'^[1-9][0-9]{0,8}$' then return false;end if;
   if (item->>field)::bigint>(case when field='unit_price_cents' then 100000000 else 100000 end) then return false;end if;
  end loop;
  threshold_value:=(item->>'minimum_quantity')::integer;price_value:=(item->>'unit_price_cents')::integer;
  first_valid:=minimum_value+ceil(greatest(0,threshold_value-minimum_value)::numeric/increment_value)::integer*increment_value;
  if threshold_value<=last_threshold or price_value>last_price or first_valid>maximum_value then return false;end if;
  last_threshold:=threshold_value;last_price:=price_value;
 end loop;
 return true;
end $$;
revoke all on function app_private.valid_reviewed_buyer_catalog_terms(jsonb) from public,anon,authenticated,service_role;

create function public.confirm_fulfillment_buyer_catalog(p_owner uuid,p_account uuid,p_variant uuid,p_batch uuid,
 p_snapshot jsonb,p_terms jsonb,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner); payload jsonb; replay jsonb;
 current_snapshot jsonb; approved jsonb; saved public.bulk_buyer_catalog; saved_json jsonb;
 event_id uuid:=gen_random_uuid(); audit_value uuid:=gen_random_uuid(); recorded timestamptz:=clock_timestamp();result jsonb;
begin
 if p_owner is null or p_account is null or p_variant is null or p_batch is null or
  p_snapshot is null or jsonb_typeof(p_snapshot)<>'object' or not app_private.valid_reviewed_buyer_catalog_terms(p_terms) then
  raise exception 'fulfillment_catalog_confirmation_input_invalid' using errcode='22023';end if;
 if p_review is null or jsonb_typeof(p_review)<>'object' or
  not(p_review ?& array['reference','notes','account_source_checked','pack_lot_checked','prices_checked']) or
  p_review-array['reference','notes','account_source_checked','pack_lot_checked','prices_checked']<>'{}'::jsonb or
  jsonb_typeof(p_review->'reference') is distinct from 'string' or length(p_review->>'reference') not between 1 and 120 or
  p_review->>'reference' is distinct from btrim(p_review->>'reference') or p_review->>'reference' ~ '[[:cntrl:]]' or
  jsonb_typeof(p_review->'notes') is distinct from 'string' or length(p_review->>'notes') not between 1 and 2000 or
  p_review->>'notes' is distinct from btrim(p_review->>'notes') or
  p_review->'account_source_checked' is distinct from 'true'::jsonb or p_review->'pack_lot_checked' is distinct from 'true'::jsonb or
  p_review->'prices_checked' is distinct from 'true'::jsonb then
  raise exception 'fulfillment_catalog_confirmation_review_required' using errcode='22023';end if;
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'variant_id',p_variant,'batch_id',p_batch,
  'snapshot',p_snapshot,'terms',p_terms,'review',p_review);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'confirm_buyer_catalog',payload);
 perform app_private.require_product_publication_authority(p_owner);
 -- Recovery is historical evidence, not renewed source/stock/sale permission.
 if replay is not null then return replay||jsonb_build_object('replayed',true);end if;
 -- Exclusive account lock also serializes absence/creation against the legacy
 -- upsert. Acquire write locks BEFORE the read's shared locks, without waits.
 perform 1 from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for update nowait;
 perform 1 from public.bulk_buyer_catalog where tenant_id=p_owner and account_id=p_account and
  variant_id=p_variant and batch_id=p_batch for update nowait;
 current_snapshot:=public.read_fulfillment_buyer_catalog_review(p_owner,p_account,p_variant,p_batch);
 if current_snapshot is distinct from p_snapshot then
  raise exception 'fulfillment_catalog_confirmation_changed' using errcode='40001';end if;
 if current_snapshot->'pricing'->>'mode'='organization_tier' then
  approved:=current_snapshot->'pricing'->'approved_pack_terms';
  if p_terms-'price_tiers' is distinct from approved-array['price_event_id','pricing_tier'] or p_terms->'price_tiers'<>'[]'::jsonb then
   raise exception 'fulfillment_catalog_confirmation_pack_price_required' using errcode='23514';end if;
 end if;
 if (current_snapshot->'existing_catalog'->>'version')::bigint>=2147483647 then
  raise exception 'fulfillment_catalog_confirmation_version_exhausted' using errcode='23514';end if;
 insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,
  minimum_quantity,quantity_increment,maximum_quantity,active,price_tiers)
 values(p_account,p_owner,p_variant,p_batch,(p_terms->>'unit_price_cents')::integer,
  (p_terms->>'minimum_quantity')::integer,(p_terms->>'quantity_increment')::integer,(p_terms->>'maximum_quantity')::integer,true,p_terms->'price_tiers')
 on conflict(account_id,variant_id,batch_id) do update set unit_price_cents=excluded.unit_price_cents,
  minimum_quantity=excluded.minimum_quantity,quantity_increment=excluded.quantity_increment,maximum_quantity=excluded.maximum_quantity,
  active=true,price_tiers=excluded.price_tiers,version=public.bulk_buyer_catalog.version+1 returning * into saved;
 insert into public.bulk_buyer_audit(id,tenant_id,actor_id,action,subject_id,created_at)
  values(audit_value,p_owner,actor,'catalog',saved.id,recorded);
 perform app_private.require_product_publication_authority(p_owner);
 perform app_private.validate_fulfillment_stock_location(p_owner,(current_snapshot->'source'->>'custodian_provider_id')::uuid,
  (current_snapshot->'source'->>'location_id')::uuid);
 saved_json:=jsonb_build_object('id',saved.id,'version',saved.version,'active',saved.active,'unit_price_cents',saved.unit_price_cents,
  'minimum_quantity',saved.minimum_quantity,'quantity_increment',saved.quantity_increment,'maximum_quantity',saved.maximum_quantity,
  'price_tiers',saved.price_tiers,'pack_price_event_id',saved.pack_price_event_id);
 result:=jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'variant_id',p_variant,'batch_id',p_batch,
  'catalog_event_id',event_id,'catalog_id',saved.id,'catalog_version',saved.version,'audit_id',audit_value,'actor_user_id',actor,
  'recorded_at',recorded,'status','buyer_catalog_saved','catalog_saved',true,
  'operation',case when current_snapshot->'existing_catalog'='null'::jsonb then 'created' else 'updated' end,
  'snapshot',current_snapshot,'terms',p_terms,'catalog',saved_json,'inventory_changed',false,'pricing_settings_changed',false,
  'source_changed',false,'payment_changed',false,'replayed',false);
 insert into app_private.fulfillment_buyer_catalog_events(id,owner_tenant_id,account_id,variant_id,batch_id,catalog_id,catalog_version,
  audit_id,actor_user_id,request_id,snapshot,terms,review,result,created_at)
 values(event_id,p_owner,p_account,p_variant,p_batch,saved.id,saved.version,audit_value,actor,p_request,current_snapshot,p_terms,p_review,result,recorded);
 return app_private.finish_fulfillment_access_request(actor,p_request,'confirm_buyer_catalog',payload,result);
exception when lock_not_available then raise exception 'fulfillment_catalog_confirmation_busy' using errcode='40001';
end $$;
revoke all on function public.confirm_fulfillment_buyer_catalog(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.confirm_fulfillment_buyer_catalog(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,uuid) to authenticated;

create function public.read_fulfillment_buyer_catalog_event(p_owner uuid,p_event uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare event app_private.fulfillment_buyer_catalog_events;
begin
 perform app_private.require_product_publication_authority(p_owner);
 select * into event from app_private.fulfillment_buyer_catalog_events where id=p_event and owner_tenant_id=p_owner;
 if event.id is null then raise exception 'fulfillment_catalog_event_denied' using errcode='42501';end if;
 return to_jsonb(event);
end $$;
revoke all on function public.read_fulfillment_buyer_catalog_event(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_catalog_event(uuid,uuid) to authenticated;

create function app_private.protect_confirmed_buyer_catalog_audit()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from app_private.fulfillment_buyer_catalog_events where audit_id=old.id) then
  raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function app_private.protect_confirmed_buyer_catalog_audit() from public,anon,authenticated,service_role;
create trigger protect_confirmed_buyer_catalog_audit before update or delete on public.bulk_buyer_audit
 for each row execute function app_private.protect_confirmed_buyer_catalog_audit();

create function app_private.check_buyer_catalog_confirmation_binding()
returns trigger language plpgsql security definer set search_path='' as $$
declare actual jsonb; actual_version integer;
begin
 if not exists(select 1 from public.fulfillment_access_request_receipts r where r.actor_user_id=new.actor_user_id and
  r.request_id=new.request_id and r.action='confirm_buyer_catalog' and r.payload=jsonb_build_object('owner_tenant_id',new.owner_tenant_id,
   'account_id',new.account_id,'variant_id',new.variant_id,'batch_id',new.batch_id,'snapshot',new.snapshot,'terms',new.terms,'review',new.review) and r.result=new.result) or
  not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=new.owner_tenant_id and
   a.actor_id=new.actor_user_id and a.action='catalog' and a.subject_id=new.catalog_id and a.created_at=new.created_at) or
  new.result->>'catalog_event_id' is distinct from new.id::text or new.result->>'catalog_id' is distinct from new.catalog_id::text or
  new.result->>'catalog_version' is distinct from new.catalog_version::text or new.result->>'audit_id' is distinct from new.audit_id::text or
  new.result->>'actor_user_id' is distinct from new.actor_user_id::text or new.result->>'owner_tenant_id' is distinct from new.owner_tenant_id::text or
  new.result->>'account_id' is distinct from new.account_id::text or new.result->>'variant_id' is distinct from new.variant_id::text or
  new.result->>'batch_id' is distinct from new.batch_id::text or new.result->'snapshot' is distinct from new.snapshot or
  new.result->'terms' is distinct from new.terms or new.result->'catalog_saved' is distinct from 'true'::jsonb or
  new.result->'inventory_changed' is distinct from 'false'::jsonb or new.result->'source_changed' is distinct from 'false'::jsonb or
  new.result->'pricing_settings_changed' is distinct from 'false'::jsonb or new.result->'payment_changed' is distinct from 'false'::jsonb or
  new.catalog_version<>coalesce((new.snapshot->'existing_catalog'->>'version')::integer,0)+1 then
  raise exception 'fulfillment_catalog_confirmation_audit_required' using errcode='23514';end if;
 select c.version,jsonb_build_object('id',c.id,'version',c.version,'active',c.active,'unit_price_cents',c.unit_price_cents,
  'minimum_quantity',c.minimum_quantity,'quantity_increment',c.quantity_increment,'maximum_quantity',c.maximum_quantity,
  'price_tiers',c.price_tiers,'pack_price_event_id',c.pack_price_event_id) into actual_version,actual
 from public.bulk_buyer_catalog c where c.id=new.catalog_id and c.tenant_id=new.owner_tenant_id and c.account_id=new.account_id and
  c.variant_id=new.variant_id and c.batch_id=new.batch_id;
 -- A second reviewed change in this same transaction must chain its exact
 -- before-image. An unreviewed trailing rewrite cannot invalidate new proof.
 if actual_version is null or actual_version<new.catalog_version or
  (actual_version=new.catalog_version and actual is distinct from new.result->'catalog') or
  (actual_version>new.catalog_version and not exists(select 1 from app_private.fulfillment_buyer_catalog_events later
   where later.catalog_id=new.catalog_id and later.catalog_version=new.catalog_version::bigint+1 and
    later.snapshot->'existing_catalog'=new.result->'catalog')) then
  raise exception 'fulfillment_catalog_confirmation_audit_required' using errcode='23514';end if;
 return null;
end $$;
revoke all on function app_private.check_buyer_catalog_confirmation_binding() from public,anon,authenticated,service_role;
create constraint trigger buyer_catalog_confirmation_binding after insert on app_private.fulfillment_buyer_catalog_events
 deferrable initially deferred for each row execute function app_private.check_buyer_catalog_confirmation_binding();
commit;
