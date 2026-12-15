-- Local continuation. A tax-review reference is separate from the order key
-- generated only after the shopper acknowledges the complete mixed-kit review.
begin;
-- Keep the explicitly enrolled sandbox connection on its existing path. A
-- live enrollment disqualifies the account from this sandbox-only exception.
create function app_private.is_preserved_tax_sandbox_account(p_tenant uuid,p_account uuid)returns boolean
language sql stable set search_path='' as $$select exists(
 select 1 from app_private.shared_stock_test_payment_accounts s join public.bulk_buyer_accounts a on a.id=s.account_id and a.tenant_id=p_tenant
 join public.payment_providers p on p.id=s.provider_id and p.tenant_id=p_tenant and p.provider_type='stripe_direct'and p.environment='test'and p.deleted_at is null
 where s.account_id=p_account and not exists(select 1 from app_private.shared_stock_live_payment_accounts l where l.account_id=p_account))$$;
revoke all on function app_private.is_preserved_tax_sandbox_account(uuid,uuid)from public,anon,authenticated,service_role;

do $sandbox$
declare definition text;needle text;begin
 definition:=pg_get_functiondef('public.prepare_fulfillment_tax_review(text,uuid,jsonb,uuid)'::regprocedure);
 needle:='if (app_private.current_fulfillment_tax_profile(tenant)->>''version'')::integer=0 then';
 if position(needle in definition)=0 then raise exception 'mixed_tax_sandbox_preparation_drift';end if;
 execute replace(definition,needle,'if (app_private.current_fulfillment_tax_profile(tenant)->>''version'')::integer=0 or (p_kind in(''supplier'',''backorder'')and app_private.is_preserved_tax_sandbox_account(tenant,p_scope))then');
 definition:=pg_get_functiondef('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)'::regprocedure);
 needle:='if (app_private.current_fulfillment_tax_profile(account.tenant_id)->>''version'')::integer=0 then';
 if position(needle in definition)=0 then raise exception 'mixed_tax_sandbox_submission_drift';end if;
 execute replace(definition,needle,'if (app_private.current_fulfillment_tax_profile(account.tenant_id)->>''version'')::integer=0 or app_private.is_preserved_tax_sandbox_account(account.tenant_id,account.id)then');
 definition:=pg_get_functiondef('app_private.guard_configured_tax_checkout()'::regprocedure);
 needle:='elsif (app_private.current_fulfillment_tax_profile(tenant)->>''version'')::integer>0';
 if position(needle in definition)=0 then raise exception 'mixed_tax_sandbox_order_guard_drift';end if;
 execute replace(definition,needle,needle||E'\n and not exists(select 1 from public.bulk_buyer_orders sandbox_order where sandbox_order.order_id=new.id and sandbox_order.tenant_id=tenant and app_private.is_preserved_tax_sandbox_account(tenant,sandbox_order.account_id))');
 definition:=pg_get_functiondef('app_private.guard_tax_payment_mode()'::regprocedure);
 needle:=' if receipt->>''engine''=''stripe_tax''then';
 if position(needle in definition)=0 then raise exception 'mixed_tax_sandbox_payment_guard_drift';end if;
 execute replace(definition,needle,$new$ if receipt is null and exists(select 1 from public.bulk_buyer_orders sandbox_order where sandbox_order.order_id=new.order_id and sandbox_order.tenant_id=new.tenant_id and app_private.is_preserved_tax_sandbox_account(new.tenant_id,sandbox_order.account_id))then
  select environment into mode from public.payment_providers where id=new.provider_id and tenant_id=new.tenant_id and deleted_at is null;
  if mode is distinct from 'test'then raise exception 'sandbox_order_live_payment_prohibited' using errcode='23514';end if;
 end if;
$new$||needle);
end $sandbox$;
create table app_private.mixed_kit_tax_bindings(
 account_id uuid not null,request_id uuid not null,actor_id uuid not null references auth.users(id),
 job_id uuid not null unique references app_private.fulfillment_tax_jobs(id),created_at timestamptz not null default clock_timestamp(),
 primary key(account_id,request_id),foreign key(account_id,request_id)references app_private.mixed_kit_order_intents(account_id,request_id)deferrable initially deferred
);
alter table app_private.mixed_kit_tax_bindings enable row level security;
revoke all on app_private.mixed_kit_tax_bindings from public,anon,authenticated,service_role;
create trigger immutable_mixed_tax_binding before update or delete on app_private.mixed_kit_tax_bindings for each row execute function app_private.reject_fulfillment_immutable_change();

-- Resolve a mixed order's separately acknowledged tax review without rebinding
-- its saved order key or allowing one calculation to fund two orders.
do $resolve$
declare definition text;needle text;begin
 definition:=pg_get_functiondef('app_private.require_current_tax_review(text,uuid,jsonb,uuid)'::regprocedure);
 needle:='current_source jsonb;begin';if position(needle in definition)=0 then raise exception 'mixed_tax_resolver_declaration_drift';end if;
 definition:=replace(definition,needle,'current_source jsonb;resolved_request uuid:=p_request;begin');
 needle:=' perform app_private.tax_review_scope_tenant(p_kind,p_scope,p_input);';
 if position(needle in definition)=0 then raise exception 'mixed_tax_resolver_authority_drift';end if;
 definition:=replace(definition,needle,needle||$new$
 if p_kind='supplier'then
  select coalesce((select tax_job.request_id from app_private.mixed_kit_tax_bindings m join app_private.fulfillment_tax_jobs tax_job on tax_job.id=m.job_id
   where m.account_id=p_scope and m.request_id=p_request and m.actor_id=actor),p_request)into resolved_request;
 end if;$new$);
 needle:='and request_id=p_request for share;';if position(needle in definition)=0 then raise exception 'mixed_tax_resolver_lookup_drift';end if;
 definition:=replace(definition,needle,'and request_id=resolved_request for share;');
 needle:='app_private.current_commerce_tax_source(p_kind,p_scope,p_input,p_request)';if position(needle in definition)=0 then raise exception 'mixed_tax_resolver_source_drift';end if;
 execute replace(definition,needle,'app_private.current_commerce_tax_source(p_kind,p_scope,p_input,resolved_request)');
end $resolve$;

create function app_private.require_mixed_tax_calculation(p_account uuid,p_input jsonb,p_tax jsonb)returns jsonb
language plpgsql set search_path='' as $$declare resolved jsonb;begin
 if p_tax is null or jsonb_typeof(p_tax)<>'object'or not(p_tax ?& array['job_id','request_id','source_hash','engine'])
 or p_tax-array['job_id','request_id','source_hash','engine']<>'{}'::jsonb
 or exists(select 1 from jsonb_each(p_tax)e where jsonb_typeof(e.value)<>'string')
 or p_tax->>'source_hash'!~'^[a-f0-9]{64}$'or p_tax->>'engine'not in('manual','stripe_tax')then raise exception 'mixed_tax_review_required' using errcode='23514';end if;
 resolved:=app_private.require_current_tax_review('supplier',p_account,jsonb_build_object('lines',p_input->'lines','notes',p_input->'notes','portal',p_input->'portal'),(p_tax->>'request_id')::uuid);
 if resolved->>'job_id'is distinct from p_tax->>'job_id'or resolved->'receipt'->>'source_hash'is distinct from p_tax->>'source_hash'or resolved->'receipt'->>'engine'is distinct from p_tax->>'engine'
 then raise exception 'mixed_tax_original_review_required' using errcode='23514';end if;
 return resolved;
end$$;
revoke all on function app_private.require_mixed_tax_calculation(uuid,jsonb,jsonb)from public,anon,authenticated,service_role;

do $review$
declare definition text;needle text;replacement text;begin
 definition:=pg_get_functiondef('app_private.read_mixed_kit_order_review(uuid,jsonb)'::regprocedure);
 needle:='read_mixed_kit_order_review(p_account uuid, p_input jsonb)';if position(needle in definition)=0 then raise exception 'mixed_tax_review_signature_drift';end if;
 definition:=replace(definition,needle,'read_mixed_kit_tax_order_review(p_account uuid,p_input jsonb,p_tax jsonb)');
 needle:='declare resolved jsonb;';if position(needle in definition)=0 then raise exception 'mixed_tax_review_declaration_drift';end if;definition:=replace(definition,needle,'declare tax_calculation jsonb;resolved jsonb;');
 needle:=' tax:=(subtotal*account.tax_basis_points+5000)/10000;total:=subtotal+tax+account.shipping_cents;';
 replacement:=$new$ tax_calculation:=app_private.require_mixed_tax_calculation(p_account,p_input,p_tax);
 if subtotal<>(tax_calculation->'receipt'->>'subtotal_cents')::bigint or account.shipping_cents<>(tax_calculation->'receipt'->>'shipping_cents')::integer then raise exception 'mixed_tax_prices_changed' using errcode='40001';end if;
 tax:=(tax_calculation->'receipt'->>'tax_cents')::bigint;total:=subtotal+tax+account.shipping_cents;$new$;
 if position(needle in definition)=0 then raise exception 'mixed_tax_review_totals_drift';end if;definition:=replace(definition,needle,replacement);
 needle:='''items'',items,''totals'',jsonb_build_object';if position(needle in definition)=0 then raise exception 'mixed_tax_review_document_drift';end if;
 execute replace(definition,needle,'''items'',items,''tax_review'',p_tax,''totals'',jsonb_build_object');
end $review$;
revoke all on function app_private.read_mixed_kit_tax_order_review(uuid,jsonb,jsonb)from public,anon,authenticated,service_role;

create function app_private.current_mixed_order_tax_review(p_account uuid,p_input jsonb,p_tax jsonb)returns jsonb
language plpgsql set search_path='' as $$declare account public.bulk_buyer_accounts;begin
 account:=app_private.lock_customer_order_intent_account(p_account);
 if p_tax is null then
  if (app_private.current_fulfillment_tax_profile(account.tenant_id)->>'version')::integer>0 and not app_private.is_preserved_tax_sandbox_account(account.tenant_id,p_account)then raise exception 'mixed_tax_review_required' using errcode='23514';end if;
  return app_private.read_mixed_kit_order_review(p_account,p_input);
 end if;
 return app_private.read_mixed_kit_tax_order_review(p_account,p_input,p_tax);
end$$;
revoke all on function app_private.current_mixed_order_tax_review(uuid,jsonb,jsonb)from public,anon,authenticated,service_role;
create function public.review_mixed_kit_tax_order(p_account uuid,p_input jsonb,p_tax jsonb default null)returns jsonb
language plpgsql security definer set search_path='' as $$begin
 perform app_private.require_customer_portal_actor();perform app_private.lock_customer_order_intent_account(p_account);
 return app_private.current_mixed_order_tax_review(p_account,p_input,p_tax);
end$$;
revoke all on function public.review_mixed_kit_tax_order(uuid,jsonb,jsonb)from public,anon,authenticated,service_role;
grant execute on function public.review_mixed_kit_tax_order(uuid,jsonb,jsonb)to authenticated;

do $bind$
declare definition text;needle text;replacement text;begin
 definition:=pg_get_functiondef('app_private.register_mixed_kit_order_intent(uuid,uuid,jsonb)'::regprocedure);
 needle:='app_private.read_mixed_kit_order_review(p_account,p_review->''input'')';
 if position(needle in definition)=0 then raise exception 'mixed_tax_registration_review_drift';end if;
 definition:=replace(definition,needle,'app_private.current_mixed_order_tax_review(p_account,p_review->''input'',p_review->''tax_review'')');
 needle:='  perform public.register_customer_order_intent(p_account,p_request,p_review->''input'');';
 replacement:=$new$  if p_review ? 'tax_review'then
   insert into app_private.mixed_kit_tax_bindings(account_id,request_id,actor_id,job_id)values(p_account,p_request,actor,(p_review->'tax_review'->>'job_id')::uuid);
  end if;
$new$||needle;
 if position(needle in definition)=0 then raise exception 'mixed_tax_registration_binding_drift';end if;execute replace(definition,needle,replacement);
 definition:=pg_get_functiondef('app_private.confirm_mixed_kit_order(uuid,uuid)'::regprocedure);
 needle:='app_private.read_mixed_kit_order_review(p_account,bound.review->''input'')';if position(needle in definition)=0 then raise exception 'mixed_tax_confirmation_review_drift';end if;
 execute replace(definition,needle,'app_private.current_mixed_order_tax_review(p_account,bound.review->''input'',bound.review->''tax_review'')');
 -- The historical validator binds saved tax evidence, never current rates or
 -- post-reservation stock. Genuine old documents keep their old shape.
 definition:=pg_get_functiondef('app_private.validate_mixed_kit_order_intent(uuid,uuid)'::regprocedure);
 needle:=' if labels is distinct from original.labels then raise exception ''mixed_order_labels_changed'' using errcode=''23514'';end if;';
 replacement:=needle||$new$
 if review ? 'tax_review'then
  if not exists(select 1 from app_private.mixed_kit_tax_bindings m join app_private.fulfillment_tax_jobs j on j.id=m.job_id join app_private.fulfillment_tax_results r on r.job_id=j.id
   where m.account_id=p_account and m.request_id=p_request and m.actor_id=original.actor_user_id and j.actor_id=m.actor_id and j.scope_kind='supplier'and j.scope_id=p_account and j.tenant_id=original.tenant_id
   and j.input=jsonb_build_object('lines',original.payload->'lines','notes',original.payload->'notes','portal',original.payload->'portal')
   and review->'tax_review'=jsonb_build_object('job_id',j.id,'request_id',j.request_id,'source_hash',j.source_hash,'engine',r.receipt->'engine')
   and review->'totals'=jsonb_build_object('subtotal_cents',r.receipt->'subtotal_cents','shipping_cents',r.receipt->'shipping_cents','tax_cents',r.receipt->'tax_cents','total_cents',r.receipt->'total_cents'))then raise exception 'mixed_tax_history_required' using errcode='23514';end if;
 elsif exists(select 1 from app_private.mixed_kit_tax_bindings where account_id=p_account and request_id=p_request)then raise exception 'mixed_tax_history_required' using errcode='23514';end if;$new$;
 if position(needle in definition)=0 then raise exception 'mixed_tax_history_validator_drift';end if;execute replace(definition,needle,replacement);
end $bind$;
commit;
