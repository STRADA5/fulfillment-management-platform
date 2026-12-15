-- UNPROMOTED LOCAL PROPOSAL. No public RPC, app grants or hosted activation.
-- Reuses canonical intent/confirmation/reservation; never deducts stock itself.
begin;
create table app_private.mixed_kit_order_intents (
 account_id uuid not null,request_id uuid not null,actor_user_id uuid not null references auth.users(id),
 policy_event_id uuid not null references app_private.mixed_kit_policy_events(id),review jsonb not null check(jsonb_typeof(review)='object'),
 primary key(account_id,request_id),foreign key(account_id,request_id) references app_private.customer_order_intents(account_id,request_id)
);
create table app_private.mixed_kit_order_confirmations (
 order_id uuid primary key references app_private.customer_order_confirmations(order_id),
 account_id uuid not null,request_id uuid not null,actor_user_id uuid not null references auth.users(id),
 policy_event_id uuid not null references app_private.mixed_kit_policy_events(id),confirmation jsonb not null check(jsonb_typeof(confirmation)='object'),
 unique(account_id,request_id),foreign key(account_id,request_id) references app_private.mixed_kit_order_intents(account_id,request_id)
);
alter table app_private.mixed_kit_order_intents enable row level security;
alter table app_private.mixed_kit_order_confirmations enable row level security;
revoke all on app_private.mixed_kit_order_intents,app_private.mixed_kit_order_confirmations from public,anon,authenticated,service_role;
create trigger protect_mixed_kit_order_intents before update or delete on app_private.mixed_kit_order_intents
 for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_mixed_kit_order_confirmations before update or delete on app_private.mixed_kit_order_confirmations
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.read_mixed_kit_order_review(p_account uuid,p_input jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare resolved jsonb;account public.bulk_buyer_accounts;entry jsonb;item jsonb;registered jsonb;portal jsonb;
 catalog public.bulk_buyer_catalog;items jsonb:='[]';subtotal bigint:=0;tax bigint;total bigint;
begin
 if jsonb_typeof(p_input) is distinct from 'object' or not(p_input ?& array['lines','expected_total','notes','portal']) or
  p_input-array['lines','expected_total','notes','portal']<>'{}'::jsonb or jsonb_typeof(p_input->'expected_total') is distinct from 'number' or
  (p_input->>'expected_total')::numeric not between 0 and 2000000000 or trunc((p_input->>'expected_total')::numeric)<>(p_input->>'expected_total')::numeric or
  jsonb_typeof(p_input->'portal') is distinct from 'string' or p_input->>'portal' !~ '^[a-z0-9][a-z0-9-]{2,62}$' or
  jsonb_typeof(p_input->'notes') not in('null','string') or char_length(coalesce(p_input->>'notes',''))>500 or
  p_input->>'notes' is distinct from nullif(btrim(coalesce(p_input->>'notes','')),'') then
  raise exception 'mixed_order_input_invalid' using errcode='22023';end if;
 resolved:=app_private.read_buyer_mixed_kit_policy_context(p_account,p_input->'lines');
 if resolved->'current_context'->'lines' is distinct from p_input->'lines' then raise exception 'mixed_order_canonical_input_required' using errcode='22023';end if;
 if resolved->'evaluation'->>'status' is distinct from 'minimum_met' then raise exception 'mixed_order_one_kit_required' using errcode='23514';end if;
 select * into account from public.bulk_buyer_accounts where id=p_account;
 portal:=public.read_bulk_buyer_portal(p_input->>'portal',p_account);
 if portal->>'status' is distinct from 'ready' or portal->'account'->>'id' is distinct from p_account::text or
  portal->'portal'->>'slug' is distinct from p_input->>'portal' then raise exception 'mixed_order_portal_changed' using errcode='40001';end if;
 for entry in select value from jsonb_array_elements(p_input->'lines') loop
  select * into catalog from public.bulk_buyer_catalog where account_id=p_account and variant_id=(entry->>'variant_id')::uuid and batch_id=(entry->>'batch_id')::uuid;
  select value into item from jsonb_array_elements(portal->'catalog') where value->>'variant_id'=entry->>'variant_id' and value->>'batch_id'=entry->>'batch_id';
  select value into registered from jsonb_array_elements(resolved->'current_context'->'catalog') where value->>'variant_id'=entry->>'variant_id';
  if item is null or registered is null then raise exception 'mixed_order_catalog_changed' using errcode='40001';end if;
  subtotal:=subtotal+catalog.unit_price_cents::bigint*(entry->>'quantity')::integer;
  items:=items||jsonb_build_array(entry||jsonb_build_object('catalog_id',catalog.id,'catalog_version',catalog.version,'product_id',registered->'product_id',
   'units_per_pack',registered->'units_per_pack','pack_price_event_id',catalog.pack_price_event_id,'unit_price_cents',catalog.unit_price_cents,
   'minimum_quantity',catalog.minimum_quantity,'quantity_increment',catalog.quantity_increment,'maximum_quantity',catalog.maximum_quantity,
   'product_name',item->>'product_name','variant_name',item->>'variant_name','sku',item->'sku')||
   case when item ? 'customer_specification' then jsonb_build_object('customer_specification',item->'customer_specification') else '{}'::jsonb end);
 end loop;
 tax:=(subtotal*account.tax_basis_points+5000)/10000;total:=subtotal+tax+account.shipping_cents;
 if subtotal>2000000000 or total>2000000000 then raise exception 'mixed_order_amount_invalid' using errcode='22023';end if;
 if total<>(p_input->>'expected_total')::integer then raise exception 'mixed_order_price_changed' using errcode='40001';end if;
 return jsonb_build_object('status','mixed_order_review','read_only',true,'order_ready',false,'input',p_input,'policy_context',resolved,
  'items',items,'totals',jsonb_build_object('subtotal_cents',subtotal,'shipping_cents',account.shipping_cents,'tax_cents',tax,'total_cents',total));
exception when lock_not_available then raise exception 'mixed_order_busy' using errcode='40001';
end $$;
revoke all on function app_private.read_mixed_kit_order_review(uuid,jsonb) from public,anon,authenticated,service_role;

-- Historical structural proof only: never re-read current availability after
-- reservation or reinterpret a saved confirmation under a later policy.
create function app_private.validate_mixed_kit_order_intent(p_account uuid,p_request uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare bound app_private.mixed_kit_order_intents;original app_private.customer_order_intents;
 event app_private.mixed_kit_policy_events;review jsonb;context jsonb;record jsonb;policy jsonb;verdict jsonb;labels jsonb:='[]';item jsonb;
begin
 select * into bound from app_private.mixed_kit_order_intents where account_id=p_account and request_id=p_request;
 select * into original from app_private.customer_order_intents where account_id=p_account and request_id=p_request;
 select * into event from app_private.mixed_kit_policy_events where id=bound.policy_event_id;
 review:=bound.review;context:=review->'policy_context'->'current_context';record:=review->'policy_context'->'record';policy:=record->'policy';
 if bound.account_id is null or original.account_id is null or event.id is null or event.decision<>'reviewed' or
  bound.actor_user_id is distinct from original.actor_user_id or original.tenant_id is distinct from event.owner_tenant_id or event.account_id<>p_account or
  review->>'status' is distinct from 'mixed_order_review' or review->'read_only' is distinct from 'true'::jsonb or review->'order_ready' is distinct from 'false'::jsonb or
  review->'input' is distinct from original.payload or context->>'actor_user_id' is distinct from original.actor_user_id::text or
  context->>'account_id' is distinct from p_account::text or context->'lines' is distinct from original.payload->'lines' or
  record->'binding' is distinct from event.binding or event.binding is distinct from jsonb_build_object('context',context->'context','dependencies',context->'dependencies') or
  policy is distinct from (event.binding->'context')||jsonb_build_object('policy_id',event.id,'policy_version',event.policy_version::text,
   'kind','mixed_kit_minimum_v1','minimum_total_kits',1,'additional_kit_increment',1,'eligible_pack_sizes',jsonb_build_array(6,10,12)) then
  raise exception 'mixed_order_intent_binding_required' using errcode='23514';end if;
 verdict:=app_private.evaluate_mixed_kit_minimum(policy,context->'context',context->'catalog',original.payload->'lines');
 if verdict->>'status' is distinct from 'minimum_met' or review->'policy_context'->'evaluation' is distinct from verdict or
  jsonb_typeof(review->'items') is distinct from 'array' or jsonb_array_length(review->'items')<>jsonb_array_length(original.payload->'lines') then
  raise exception 'mixed_order_intent_binding_required' using errcode='23514';end if;
 for item in select value from jsonb_array_elements(review->'items') loop
  if not exists(select 1 from app_private.fulfillment_variant_packs p join app_private.fulfillment_pack_tier_price_events e on e.variant_id=p.variant_id
   where p.variant_id=(item->>'variant_id')::uuid and p.product_id=(item->>'product_id')::uuid and p.units_per_pack=(item->>'units_per_pack')::integer
    and e.id=(item->>'pack_price_event_id')::uuid and e.owner_tenant_id=original.tenant_id) or not exists(
    select 1 from jsonb_array_elements(context->'catalog') c where c->>'variant_id'=item->>'variant_id' and c->>'batch_id'=item->>'batch_id'
     and c->>'product_id'=item->>'product_id' and c->>'units_per_pack'=item->>'units_per_pack' and c->>'pack_price_event_id'=item->>'pack_price_event_id') then
   raise exception 'mixed_order_registered_evidence_required' using errcode='23514';end if;
  labels:=labels||jsonb_build_array(jsonb_build_object('variant_id',item->'variant_id','batch_id',item->'batch_id','quantity',item->'quantity',
   'product_name',item->'product_name','variant_name',item->'variant_name','sku',item->'sku')||
   case when item ? 'customer_specification' then jsonb_build_object('customer_specification',item->'customer_specification') else '{}'::jsonb end);
 end loop;
 if labels is distinct from original.labels then raise exception 'mixed_order_labels_changed' using errcode='23514';end if;
end $$;
revoke all on function app_private.validate_mixed_kit_order_intent(uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.check_mixed_kit_order_intent()
returns trigger language plpgsql security definer set search_path='' as $$begin
 perform app_private.require_customer_portal_actor();
 perform app_private.lock_customer_order_intent_account(new.account_id);
 perform app_private.validate_mixed_kit_order_intent(new.account_id,new.request_id);return null;
end $$;
revoke all on function app_private.check_mixed_kit_order_intent() from public,anon,authenticated,service_role;
create constraint trigger mixed_kit_order_intent_binding after insert on app_private.mixed_kit_order_intents
 deferrable initially deferred for each row execute function app_private.check_mixed_kit_order_intent();

create function app_private.check_mixed_kit_order_confirmation()
returns trigger language plpgsql security definer set search_path='' as $$
declare original app_private.customer_order_confirmations;bound app_private.mixed_kit_order_intents;begin
 perform app_private.require_customer_portal_actor();
 perform app_private.lock_customer_order_intent_account(new.account_id);
 perform app_private.validate_mixed_kit_order_intent(new.account_id,new.request_id);
 select * into bound from app_private.mixed_kit_order_intents where account_id=new.account_id and request_id=new.request_id;
 select * into original from app_private.customer_order_confirmations where order_id=new.order_id;
 if original.order_id is null or (original.account_id,original.request_id,original.actor_user_id) is distinct from (new.account_id,new.request_id,new.actor_user_id) or
  bound.actor_user_id is distinct from new.actor_user_id or bound.policy_event_id is distinct from new.policy_event_id or new.confirmation is distinct from to_jsonb(original) then
  raise exception 'mixed_order_confirmation_binding_required' using errcode='23514';end if;
 return null;
end $$;
revoke all on function app_private.check_mixed_kit_order_confirmation() from public,anon,authenticated,service_role;
create constraint trigger mixed_kit_order_confirmation_binding after insert on app_private.mixed_kit_order_confirmations
 deferrable initially deferred for each row execute function app_private.check_mixed_kit_order_confirmation();

-- Insert-only fences do not backfill or revalidate genuine pre-upgrade records.
-- A stale/withdrawn scoped policy must not silently reopen a legacy fresh path.
-- Deferred triggers run after the RPC's definer context has ended. These three
-- closed private trigger functions need internal lookup privileges, with fresh
-- actor/account checks; no definer RPC or application EXECUTE grant is added.
create function app_private.guard_mixed_kit_legacy_insert()
returns trigger language plpgsql security definer set search_path='' as $$begin
 perform app_private.require_customer_portal_actor();
 perform app_private.lock_customer_order_intent_account(new.account_id);
 if exists(select 1 from app_private.mixed_kit_policy_events where account_id=new.account_id) then
  if tg_table_name='customer_order_intents' then
   perform app_private.validate_mixed_kit_order_intent(new.account_id,new.request_id);
  elsif not exists(select 1 from app_private.mixed_kit_order_confirmations c where c.order_id=new.order_id and c.account_id=new.account_id
   and c.request_id=new.request_id and c.actor_user_id=new.actor_user_id and c.confirmation=to_jsonb(new)) then
   raise exception 'mixed_order_gateway_required' using errcode='23514';end if;
 end if;
 return null;
end $$;
revoke all on function app_private.guard_mixed_kit_legacy_insert() from public,anon,authenticated,service_role;
create constraint trigger mixed_kit_fresh_intent_gateway after insert on app_private.customer_order_intents
 deferrable initially deferred for each row execute function app_private.guard_mixed_kit_legacy_insert();
create constraint trigger mixed_kit_fresh_confirmation_gateway after insert on app_private.customer_order_confirmations
 deferrable initially deferred for each row execute function app_private.guard_mixed_kit_legacy_insert();

create function app_private.read_mixed_kit_order_request(p_account uuid,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();account public.bulk_buyer_accounts;
 bound app_private.mixed_kit_order_intents;original app_private.customer_order_intents;saved app_private.mixed_kit_order_confirmations;document jsonb;
begin
 if p_request is null then raise exception 'mixed_order_request_invalid' using errcode='22023';end if;
 account:=app_private.lock_customer_order_intent_account(p_account);
 select * into bound from app_private.mixed_kit_order_intents where account_id=p_account and request_id=p_request and actor_user_id=actor;
 if found then
  perform app_private.validate_mixed_kit_order_intent(p_account,p_request);
  select * into original from app_private.customer_order_intents where account_id=p_account and request_id=p_request;
  select * into saved from app_private.mixed_kit_order_confirmations where account_id=p_account and request_id=p_request;
  document:=app_private.customer_order_intent_document(original);
  if (document->>'state'='submitted') is distinct from (saved.order_id is not null) or
   (saved.order_id is not null and saved.confirmation is distinct from document->'confirmation') then
   raise exception 'mixed_order_original_proof_unavailable' using errcode='23514';end if;
  document:=jsonb_build_object('base_intent',document,'review',bound.review,'policy_event_id',bound.policy_event_id,'confirmation',saved.confirmation);
 end if;
 perform app_private.require_buyer_account_access(account);
 return jsonb_build_object('account_id',p_account,'actor_user_id',actor,'request_id',p_request,'read_only',true,'order_ready',false,'request',document);
end $$;
revoke all on function app_private.read_mixed_kit_order_request(uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.register_mixed_kit_order_intent(p_account uuid,p_request uuid,p_review jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();account public.bulk_buyer_accounts;bound app_private.mixed_kit_order_intents;current_review jsonb;
begin
 if p_request is null or jsonb_typeof(p_review) is distinct from 'object' then raise exception 'mixed_order_review_required' using errcode='22023';end if;
 account:=app_private.lock_customer_order_intent_account(p_account);
 select * into bound from app_private.mixed_kit_order_intents where account_id=p_account and request_id=p_request;
 if found then
  if bound.actor_user_id<>actor or bound.review is distinct from p_review then raise exception 'mixed_order_request_conflict' using errcode='23505';end if;
 else
  if exists(select 1 from app_private.customer_order_intents where account_id=p_account and request_id=p_request) or
   exists(select 1 from public.bulk_buyer_orders where account_id=p_account and request_id=p_request) then
   raise exception 'mixed_order_existing_key_not_rebound' using errcode='23505';end if;
  current_review:=app_private.read_mixed_kit_order_review(p_account,p_review->'input');
  if current_review is distinct from p_review then raise exception 'mixed_order_review_changed' using errcode='40001';end if;
  perform public.register_customer_order_intent(p_account,p_request,p_review->'input');
  insert into app_private.mixed_kit_order_intents(account_id,request_id,actor_user_id,policy_event_id,review)
   values(p_account,p_request,actor,(p_review->'policy_context'->'record'->'policy'->>'policy_id')::uuid,p_review);
 end if;
 return app_private.read_mixed_kit_order_request(p_account,p_request);
exception when lock_not_available then raise exception 'mixed_order_busy' using errcode='40001';
end $$;
revoke all on function app_private.register_mixed_kit_order_intent(uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create function app_private.confirm_mixed_kit_order(p_account uuid,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();account public.bulk_buyer_accounts;bound app_private.mixed_kit_order_intents;
 saved app_private.mixed_kit_order_confirmations;original app_private.customer_order_confirmations;entry jsonb;current_review jsonb;result jsonb;replayed boolean:=false;
begin
 if p_request is null then raise exception 'mixed_order_request_invalid' using errcode='22023';end if;
 account:=app_private.lock_customer_order_intent_account(p_account);
 select * into bound from app_private.mixed_kit_order_intents where account_id=p_account and request_id=p_request and actor_user_id=actor;
 if bound.account_id is null then raise exception 'mixed_order_original_proof_unavailable' using errcode='23514';end if;
 perform app_private.validate_mixed_kit_order_intent(p_account,p_request);
 select * into saved from app_private.mixed_kit_order_confirmations where account_id=p_account and request_id=p_request;
 if found then replayed:=true;
 else
  if exists(select 1 from app_private.customer_order_confirmations where account_id=p_account and request_id=p_request) then
   raise exception 'mixed_order_original_proof_unavailable' using errcode='23514';end if;
  -- Own the exact canonical reservation rows before the existing submit RPC:
  -- no wait/skip fallback, hand-written deduction or synthetic successful stub.
  for entry in select value from jsonb_array_elements(bound.review->'input'->'lines') order by value->>'batch_id',value->>'variant_id' loop
   perform 1 from public.bulk_buyer_catalog where account_id=p_account and variant_id=(entry->>'variant_id')::uuid and batch_id=(entry->>'batch_id')::uuid for update nowait;
   perform 1 from public.batches where id=(entry->>'batch_id')::uuid and tenant_id=account.tenant_id for update nowait;
   perform 1 from public.fulfillment_stock_balances where stock_owner_tenant_id=account.tenant_id and location_id=account.fulfillment_location_id and batch_id=(entry->>'batch_id')::uuid for update nowait;
  end loop;
  current_review:=app_private.read_mixed_kit_order_review(p_account,bound.review->'input');
  if current_review is distinct from bound.review then raise exception 'mixed_order_review_changed' using errcode='40001';end if;
  result:=public.submit_bulk_buyer_order(p_request,p_account,bound.review->'input'->'lines',(bound.review->'input'->>'expected_total')::integer,bound.review->'input'->>'notes');
  select * into original from app_private.customer_order_confirmations where order_id=(result->>'order_id')::uuid and account_id=p_account and request_id=p_request and actor_user_id=actor;
  if original.order_id is null then raise exception 'mixed_order_original_proof_unavailable' using errcode='23514';end if;
  insert into app_private.mixed_kit_order_confirmations(order_id,account_id,request_id,actor_user_id,policy_event_id,confirmation)
   values(original.order_id,p_account,p_request,actor,bound.policy_event_id,to_jsonb(original));
 end if;
 return jsonb_build_object('status','mixed_order_submitted','replayed',replayed,'historical',true,'order_ready',false,
  'document',app_private.read_mixed_kit_order_request(p_account,p_request));
exception when lock_not_available then raise exception 'mixed_order_busy' using errcode='40001';
end $$;
revoke all on function app_private.confirm_mixed_kit_order(uuid,uuid) from public,anon,authenticated,service_role;
commit;
