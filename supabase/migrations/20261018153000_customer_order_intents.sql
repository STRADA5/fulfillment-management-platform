-- LOCAL ONLY. Exact hosted installation/backup/ACL approval is separate.
-- Durable customer-reviewed inputs, not orders, quotes, stock or payment holds.
begin;
create table app_private.customer_order_intents (
 account_id uuid not null references public.bulk_buyer_accounts(id),request_id uuid not null,
 tenant_id uuid not null references public.tenants(id),actor_user_id uuid not null references auth.users(id),
 payload jsonb not null check(jsonb_typeof(payload)='object'),labels jsonb not null check(jsonb_typeof(labels)='array'),
 audit_id uuid not null unique references public.bulk_buyer_audit(id),created_at timestamptz not null,
 primary key(account_id,request_id)
);
create index customer_order_intent_actor_history on app_private.customer_order_intents(account_id,actor_user_id,created_at desc,request_id desc);
create table app_private.customer_order_intent_closures (
 account_id uuid not null,request_id uuid not null,actor_user_id uuid not null references auth.users(id),
 disposition text not null check(disposition in ('submitted','abandoned')),
 order_id uuid unique references app_private.customer_order_confirmations(order_id),
 audit_id uuid not null unique references public.bulk_buyer_audit(id),created_at timestamptz not null,
 primary key(account_id,request_id),foreign key(account_id,request_id) references app_private.customer_order_intents(account_id,request_id),
 check((disposition='submitted' and order_id is not null) or (disposition='abandoned' and order_id is null))
);
alter table app_private.customer_order_intents enable row level security;
alter table app_private.customer_order_intent_closures enable row level security;
revoke all on app_private.customer_order_intents,app_private.customer_order_intent_closures from public,anon,authenticated,service_role;
create trigger protect_customer_order_intents before update or delete on app_private.customer_order_intents
 for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_customer_order_intent_closures before update or delete on app_private.customer_order_intent_closures
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.lock_customer_order_intent_account(p_account uuid)
returns public.bulk_buyer_accounts language plpgsql security definer set search_path='' as $$
declare account public.bulk_buyer_accounts;
begin
 perform app_private.require_customer_portal_actor();
 if p_account is null then raise exception 'customer_intent_input_invalid' using errcode='22023';end if;
 select * into account from public.bulk_buyer_accounts where id=p_account for update nowait;
 perform app_private.require_buyer_account_access(account);
 return account;
exception when lock_not_available then raise exception 'customer_intent_busy' using errcode='40001';
end $$;
revoke all on function app_private.lock_customer_order_intent_account(uuid) from public,anon,authenticated,service_role;

create function app_private.check_customer_order_intent_binding()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.bulk_buyer_accounts a where a.id=new.account_id and a.tenant_id=new.tenant_id) or
  not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=new.tenant_id and a.actor_id=new.actor_user_id
   and a.action='customer_order_intent_registered' and a.subject_id=new.request_id and a.created_at=new.created_at) or
  jsonb_array_length(new.labels)<>jsonb_array_length(new.payload->'lines') then
  raise exception 'customer_intent_binding_required' using errcode='23514';end if;
 return null;
end $$;
revoke all on function app_private.check_customer_order_intent_binding() from public,anon,authenticated,service_role;
create constraint trigger customer_order_intent_binding after insert on app_private.customer_order_intents
 deferrable initially deferred for each row execute function app_private.check_customer_order_intent_binding();

create function app_private.customer_intent_submission_matches(i app_private.customer_order_intents,c app_private.customer_order_confirmations)
returns boolean language sql stable set search_path='' as $$
 select c.account_id=i.account_id and c.request_id=i.request_id and c.actor_user_id=i.actor_user_id and c.tenant_id=i.tenant_id
  and i.payload=jsonb_build_object('lines',c.payload->'input_lines','expected_total',c.payload->'expected_total','notes',c.payload->'notes','portal',c.payload->'portal')
$$;
revoke all on function app_private.customer_intent_submission_matches(app_private.customer_order_intents,app_private.customer_order_confirmations) from public,anon,authenticated,service_role;

create function app_private.check_customer_order_intent_closure_binding()
returns trigger language plpgsql security definer set search_path='' as $$
declare intent app_private.customer_order_intents;proof app_private.customer_order_confirmations;
begin
 select * into intent from app_private.customer_order_intents where account_id=new.account_id and request_id=new.request_id;
 if intent.actor_user_id is distinct from new.actor_user_id then raise exception 'customer_intent_closure_binding_required' using errcode='23514';end if;
 if new.disposition='submitted' then
  select * into proof from app_private.customer_order_confirmations where order_id=new.order_id;
  if proof.order_id is null or not app_private.customer_intent_submission_matches(intent,proof) or
   (new.audit_id,new.created_at) is distinct from (proof.audit_id,proof.created_at) then
   raise exception 'customer_intent_closure_binding_required' using errcode='23514';end if;
 elsif exists(select 1 from public.bulk_buyer_orders where account_id=new.account_id and request_id=new.request_id) or
  not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=intent.tenant_id and a.actor_id=new.actor_user_id
   and a.action='customer_order_intent_abandoned' and a.subject_id=new.request_id and a.created_at=new.created_at) then
  raise exception 'customer_intent_closure_binding_required' using errcode='23514';
 end if;
 return null;
end $$;
revoke all on function app_private.check_customer_order_intent_closure_binding() from public,anon,authenticated,service_role;
create constraint trigger customer_order_intent_closure_binding after insert on app_private.customer_order_intent_closures
 deferrable initially deferred for each row execute function app_private.check_customer_order_intent_closure_binding();

create function app_private.protect_customer_order_intent_audit()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from app_private.customer_order_intents where audit_id=old.id) or
  exists(select 1 from app_private.customer_order_intent_closures where audit_id=old.id) then
  raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function app_private.protect_customer_order_intent_audit() from public,anon,authenticated,service_role;
create trigger protect_customer_order_intent_audit before update or delete on public.bulk_buyer_audit
 for each row execute function app_private.protect_customer_order_intent_audit();

-- Called only after the existing submit RPC owns its normal account lock.
-- Unregistered legacy keys retain their existing ABI and behavior. A registered
-- abandoned key can never be submitted later, including by that legacy RPC.
create function app_private.guard_customer_order_intent(p_account uuid,p_request uuid,p_actor uuid,p_lines jsonb,p_total integer,p_note text)
returns void language plpgsql security definer set search_path='' as $$
declare intent app_private.customer_order_intents;closure app_private.customer_order_intent_closures;
begin
 select * into intent from app_private.customer_order_intents where account_id=p_account and request_id=p_request;
 if not found then return;end if;
 if intent.actor_user_id<>p_actor or intent.payload->'lines' is distinct from p_lines or
  (intent.payload->>'expected_total')::integer is distinct from p_total or intent.payload->>'notes' is distinct from p_note then
  raise exception 'customer_intent_request_conflict' using errcode='23505';end if;
 select * into closure from app_private.customer_order_intent_closures where account_id=p_account and request_id=p_request;
 if closure.disposition='abandoned' then raise exception 'customer_intent_abandoned' using errcode='23514';end if;
 if closure.disposition is null and not exists(select 1 from public.bulk_buyer_portals where tenant_id=intent.tenant_id and enabled and slug=intent.payload->>'portal') then
  raise exception 'customer_intent_portal_changed' using errcode='40001';end if;
end $$;
revoke all on function app_private.guard_customer_order_intent(uuid,uuid,uuid,jsonb,integer,text) from public,anon,authenticated,service_role;

create function app_private.close_submitted_customer_order_intent()
returns trigger language plpgsql security definer set search_path='' as $$
declare intent app_private.customer_order_intents;
begin
 select * into intent from app_private.customer_order_intents where account_id=new.account_id and request_id=new.request_id;
 if not found then return new;end if;
 if not app_private.customer_intent_submission_matches(intent,new) or
  exists(select 1 from app_private.customer_order_intent_closures where account_id=new.account_id and request_id=new.request_id) then
  raise exception 'customer_intent_submission_conflict' using errcode='23505';end if;
 insert into app_private.customer_order_intent_closures(account_id,request_id,actor_user_id,disposition,order_id,audit_id,created_at)
 values(new.account_id,new.request_id,new.actor_user_id,'submitted',new.order_id,new.audit_id,new.created_at);
 return new;
end $$;
revoke all on function app_private.close_submitted_customer_order_intent() from public,anon,authenticated,service_role;
create trigger close_submitted_customer_order_intent after insert on app_private.customer_order_confirmations
 for each row execute function app_private.close_submitted_customer_order_intent();

create function app_private.customer_order_intent_document(i app_private.customer_order_intents)
returns jsonb language plpgsql security definer set search_path='' as $$
declare closure app_private.customer_order_intent_closures;proof app_private.customer_order_confirmations;
begin
 select * into closure from app_private.customer_order_intent_closures where account_id=i.account_id and request_id=i.request_id;
 if closure.disposition='submitted' then
  select * into proof from app_private.customer_order_confirmations where order_id=closure.order_id;
  if proof.order_id is null or not app_private.customer_intent_submission_matches(i,proof) then
   raise exception 'customer_intent_history_unavailable' using errcode='23514';end if;
 elsif exists(select 1 from public.bulk_buyer_orders where account_id=i.account_id and request_id=i.request_id) then
  raise exception 'customer_intent_history_unavailable' using errcode='23514';end if;
 return to_jsonb(i)||jsonb_build_object('state',coalesce(closure.disposition,'prepared'),
  'closure',case when closure.account_id is not null then to_jsonb(closure) else null end,
  'confirmation',case when proof.order_id is not null then to_jsonb(proof) else null end);
end $$;
revoke all on function app_private.customer_order_intent_document(app_private.customer_order_intents) from public,anon,authenticated,service_role;

create function public.register_customer_order_intent(p_account uuid,p_request uuid,p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();account public.bulk_buyer_accounts;intent app_private.customer_order_intents;
 portal jsonb;entry jsonb;item jsonb;labels jsonb:='[]';audit public.bulk_buyer_audit;replayed boolean:=false;
begin
 if p_request is null or jsonb_typeof(p_input) is distinct from 'object' or not p_input ?& array['lines','expected_total','notes','portal'] or
  (select count(*) from jsonb_object_keys(p_input))<>4 or jsonb_typeof(p_input->'lines') is distinct from 'array' or
  jsonb_array_length(p_input->'lines') not between 1 and 50 or jsonb_typeof(p_input->'expected_total') is distinct from 'number' or
  (p_input->>'expected_total')::numeric not between 0 and 2000000000 or trunc((p_input->>'expected_total')::numeric)<>(p_input->>'expected_total')::numeric or
  jsonb_typeof(p_input->'portal') is distinct from 'string' or p_input->>'portal' !~ '^[a-z0-9][a-z0-9-]{2,62}$' or
  jsonb_typeof(p_input->'notes') not in ('null','string') or char_length(coalesce(p_input->>'notes',''))>500 or
  p_input->>'notes' is distinct from nullif(btrim(coalesce(p_input->>'notes','')),'') then
  raise exception 'customer_intent_input_invalid' using errcode='22023';end if;
 for entry in select * from jsonb_array_elements(p_input->'lines') loop
  if jsonb_typeof(entry)<>'object' or not entry ?& array['variant_id','batch_id','quantity'] or (select count(*) from jsonb_object_keys(entry))<>3 or
   jsonb_typeof(entry->'variant_id') is distinct from 'string' or jsonb_typeof(entry->'batch_id') is distinct from 'string' or
   (entry->>'variant_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or
   (entry->>'batch_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or
   jsonb_typeof(entry->'quantity') is distinct from 'number' or (entry->>'quantity')::numeric not between 1 and 100000 or
   trunc((entry->>'quantity')::numeric)<>(entry->>'quantity')::numeric then raise exception 'customer_intent_input_invalid' using errcode='22023';end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p_input->'lines') e group by (e->>'variant_id')::uuid having count(*)>1) then
  raise exception 'customer_intent_input_invalid' using errcode='22023';end if;
 account:=app_private.lock_customer_order_intent_account(p_account);
 select * into intent from app_private.customer_order_intents where account_id=p_account and request_id=p_request;
 if found then
  if intent.actor_user_id<>actor or intent.payload is distinct from p_input then raise exception 'customer_intent_request_conflict' using errcode='23505';end if;
  replayed:=true;
 else
  if exists(select 1 from public.bulk_buyer_orders where account_id=p_account and request_id=p_request) then
   raise exception 'customer_intent_existing_order_requires_review' using errcode='23505';end if;
  portal:=public.read_bulk_buyer_portal(p_input->>'portal',p_account);
  if portal->>'status' is distinct from 'ready' or portal->'account'->>'id' is distinct from p_account::text or
   portal->'portal'->>'slug' is distinct from p_input->>'portal' or portal->'account'->>'currency' is distinct from 'USD' then
   raise exception 'customer_intent_catalog_unavailable' using errcode='23514';end if;
  for entry in select * from jsonb_array_elements(p_input->'lines') loop
   select e into item from jsonb_array_elements(portal->'catalog') e where (e->>'variant_id')::uuid=(entry->>'variant_id')::uuid and (e->>'batch_id')::uuid=(entry->>'batch_id')::uuid;
   if item is null or (entry->>'quantity')::integer<(item->>'minimum_quantity')::integer or
    (entry->>'quantity')::integer>least((item->>'maximum_quantity')::integer,(item->>'quantity_available')::integer) or
    ((entry->>'quantity')::integer-(item->>'minimum_quantity')::integer)%(item->>'quantity_increment')::integer<>0 then
    raise exception 'customer_intent_catalog_changed' using errcode='40001';end if;
   labels:=labels||jsonb_build_array(jsonb_build_object('variant_id',entry->>'variant_id','batch_id',entry->>'batch_id','quantity',entry->'quantity',
    'product_name',item->>'product_name','variant_name',item->>'variant_name','sku',item->'sku'));
  end loop;
  insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(account.tenant_id,actor,'customer_order_intent_registered',p_request,clock_timestamp()) returning * into audit;
  insert into app_private.customer_order_intents(account_id,request_id,tenant_id,actor_user_id,payload,labels,audit_id,created_at)
  values(p_account,p_request,account.tenant_id,actor,p_input,labels,audit.id,audit.created_at);
 end if;
 perform app_private.require_buyer_account_access(account);
 return jsonb_build_object('status','intent_registered','account_id',p_account,'actor_user_id',actor,'request_id',p_request,'replayed',replayed);
end $$;
revoke all on function public.register_customer_order_intent(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.register_customer_order_intent(uuid,uuid,jsonb) to authenticated;

create function public.read_customer_order_intent(p_account uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();account public.bulk_buyer_accounts;intent app_private.customer_order_intents;document jsonb;
begin
 if p_request is null then raise exception 'customer_intent_input_invalid' using errcode='22023';end if;
 account:=app_private.lock_customer_order_intent_account(p_account);
 select * into intent from app_private.customer_order_intents where account_id=p_account and request_id=p_request and actor_user_id=actor;
 if found then document:=app_private.customer_order_intent_document(intent);end if;
 perform app_private.require_buyer_account_access(account);
 -- NULL is never a conclusive negative. Registered prepared state is only an
 -- observation under the account lock, not a promise against a future submit.
 return jsonb_build_object('account_id',p_account,'actor_user_id',actor,'request_id',p_request,'read_only',true,'intent',document,
  'observed_at',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
end $$;
revoke all on function public.read_customer_order_intent(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_customer_order_intent(uuid,uuid) to authenticated;

create function public.abandon_customer_order_intent(p_account uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();account public.bulk_buyer_accounts;intent app_private.customer_order_intents;
 closure app_private.customer_order_intent_closures;audit public.bulk_buyer_audit;replayed boolean:=false;
begin
 if p_request is null then raise exception 'customer_intent_input_invalid' using errcode='22023';end if;
 account:=app_private.lock_customer_order_intent_account(p_account);
 select * into intent from app_private.customer_order_intents where account_id=p_account and request_id=p_request and actor_user_id=actor;
 if not found then raise exception 'customer_intent_unavailable' using errcode='42501';end if;
 select * into closure from app_private.customer_order_intent_closures where account_id=p_account and request_id=p_request;
 if closure.disposition='submitted' or exists(select 1 from public.bulk_buyer_orders where account_id=p_account and request_id=p_request) then
  raise exception 'customer_intent_already_submitted' using errcode='23514';end if;
 if closure.disposition='abandoned' then replayed:=true;
 else
  insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(intent.tenant_id,actor,'customer_order_intent_abandoned',p_request,clock_timestamp()) returning * into audit;
  insert into app_private.customer_order_intent_closures(account_id,request_id,actor_user_id,disposition,order_id,audit_id,created_at)
  values(p_account,p_request,actor,'abandoned',null,audit.id,audit.created_at);
 end if;
 perform app_private.require_buyer_account_access(account);
 return jsonb_build_object('status','intent_abandoned','account_id',p_account,'actor_user_id',actor,'request_id',p_request,'replayed',replayed);
end $$;
revoke all on function public.abandon_customer_order_intent(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.abandon_customer_order_intent(uuid,uuid) to authenticated;

create function public.list_customer_order_intents(p_account uuid,p_before_at timestamptz default null,p_before_request uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();account public.bulk_buyer_accounts;items jsonb;more boolean;last_item jsonb;
begin
 if (p_before_at is null)<>(p_before_request is null) or (p_before_at is not null and
  (not isfinite(p_before_at) or p_before_at<'0001-01-01T00:00:00Z'::timestamptz or p_before_at>='10000-01-01T00:00:00Z'::timestamptz)) then
  raise exception 'customer_intent_input_invalid' using errcode='22023';end if;
 account:=app_private.lock_customer_order_intent_account(p_account);
 with candidates as materialized (
  select i.*,app_private.customer_order_intent_document(i) as document from app_private.customer_order_intents i
  where i.account_id=p_account and i.actor_user_id=actor and (p_before_at is null or (i.created_at,i.request_id)<(p_before_at,p_before_request))
  order by i.created_at desc,i.request_id desc limit 51
 ),page as (select * from candidates order by created_at desc,request_id desc limit 50)
 select coalesce((select jsonb_agg(jsonb_build_object('request_id',request_id,'registered_at',to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'state',document->>'state','expected_total',payload->'expected_total','line_count',jsonb_array_length(labels),'first_label',labels->0,
  'order_id',document->'closure'->'order_id') order by created_at desc,request_id desc) from page),'[]'::jsonb),(select count(*)>50 from candidates)
 into items,more;
 last_item:=items->-1;perform app_private.require_buyer_account_access(account);
 return jsonb_build_object('account_id',p_account,'actor_user_id',actor,'read_only',true,'items',items,
  'next_cursor',case when more then jsonb_build_object('registered_at',last_item->>'registered_at','request_id',last_item->>'request_id') else null end);
end $$;
revoke all on function public.list_customer_order_intents(uuid,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_customer_order_intents(uuid,timestamptz,uuid) to authenticated;

do $intent_guard_adapter$
declare definition text;needle text:='  select orders.id, orders.order_number, orders.total_cents, orders.payment_status, link.requested_by, link.request_payload';
begin
 definition:=pg_get_functiondef('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)'::regprocedure);
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then raise exception 'customer_intent_submit_source_changed';end if;
 execute replace(definition,needle,'  perform app_private.guard_customer_order_intent(account.id,p_request,actor,p_lines,p_expected_total,note);'||chr(10)||needle);
end $intent_guard_adapter$;
commit;
