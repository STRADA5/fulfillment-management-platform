-- Opt-in, automatic unpaid invoices for new emailed quote acceptances only.
begin;
do $guard$ begin
if (select md5(pg_get_functiondef(p.oid))from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'and p.proname='accept_emailed_fulfillment_quote'and pg_get_function_identity_arguments(p.oid)='p_token_hash text')is distinct from '54d2a0617833634c176282b1d9a8ad9b'then raise exception 'quote_invoice_predecessor_changed: accept_emailed_fulfillment_quote';end if;
if (select md5(pg_get_functiondef(p.oid))from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'and p.proname='list_fulfillment_quote_acceptances'and pg_get_function_identity_arguments(p.oid)='p_tenant uuid')is distinct from '079f90ddd0d8f589a34a500f0caad4b6'then raise exception 'quote_invoice_predecessor_changed: list_fulfillment_quote_acceptances';end if;
if (select md5(pg_get_functiondef(p.oid))from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'and p.proname='read_emailed_fulfillment_quote'and pg_get_function_identity_arguments(p.oid)='p_token_hash text')is distinct from '90061fe3626bf7be54bbe6a36941e16c'then raise exception 'quote_invoice_predecessor_changed: read_emailed_fulfillment_quote';end if;
if (select md5(pg_get_functiondef(p.oid))from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'and p.proname='read_fulfillment_quote_acceptance'and pg_get_function_identity_arguments(p.oid)='p_tenant uuid, p_quote uuid')is distinct from '93a8d6b9d434d88046218a4da0779534'then raise exception 'quote_invoice_predecessor_changed: read_fulfillment_quote_acceptance';end if;
end $guard$;
-- Local candidate. Accepted quote invoices are immutable financial snapshots.
-- No order, stock allocation, account grant, provider call or payment success.
create function app_private.valid_quote_invoice_tax_rates(p_rates jsonb)returns boolean
language sql immutable security invoker set search_path=''as $f$
 select coalesce(jsonb_typeof(p_rates)='object',false) and not exists(
  select 1 from jsonb_each(case when jsonb_typeof(p_rates)='object'then p_rates else '{}'::jsonb end)e
  where e.key not in('peptides','pharmaceuticals','medical-supplies','cosmetics','vitamins-supplements','cartridges','tests')
   or not(case when jsonb_typeof(e.value)='number'and e.value::text~'^(0|[1-9][0-9]{0,4})$'then e.value::text::integer between 0 and 10000 else false end));
$f$;
revoke all on function app_private.valid_quote_invoice_tax_rates(jsonb)from public,anon,authenticated,service_role;
create table app_private.fulfillment_quote_invoice_settings(
 tenant_id uuid primary key references public.tenants(id),enabled boolean not null default false,
 enabled_from timestamptz not null default clock_timestamp(),approval_reference text not null check(length(approval_reference)between 1 and 500),
 category_tax_rates jsonb not null default '{}'::jsonb check(app_private.valid_quote_invoice_tax_rates(category_tax_rates))
);
create sequence app_private.fulfillment_quote_invoice_number_sequence minvalue 1 maxvalue 99999999 no cycle;
create table app_private.fulfillment_accepted_quote_invoices(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id),
 quote_id uuid not null unique references app_private.fulfillment_client_quotes(id),
 acceptance_id uuid not null unique references app_private.fulfillment_quote_acceptances(id),
 invoice_number text not null check(invoice_number~'^SFI-[0-9]{8}$'),
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 subtotal_cents integer not null check(subtotal_cents between 1 and 2000000000),
 discount_cents integer not null check(discount_cents>=0 and discount_cents<subtotal_cents),
 shipping_cents integer not null check(shipping_cents between 0 and 100000000),
 total_cents integer not null check(total_cents between 1 and 2000000000),
 currency text not null default 'USD'check(currency='USD'),
 tax_status text not null default 'requires_review'check(tax_status='requires_review'),
 tax_policy_snapshot jsonb not null default '{}'::jsonb check(app_private.valid_quote_invoice_tax_rates(tax_policy_snapshot)),
 generation_source text not null default 'emailed_quote_acceptance'check(generation_source='emailed_quote_acceptance'),
 issued_at timestamptz not null default clock_timestamp(),
 unique(tenant_id,invoice_number),check(total_cents::bigint=subtotal_cents::bigint-discount_cents+shipping_cents)
);
alter table app_private.fulfillment_quote_invoice_settings enable row level security;
alter table app_private.fulfillment_accepted_quote_invoices enable row level security;
revoke all on app_private.fulfillment_quote_invoice_settings,app_private.fulfillment_accepted_quote_invoices from public,anon,authenticated,service_role;
revoke all on sequence app_private.fulfillment_quote_invoice_number_sequence from public,anon,authenticated,service_role;
create trigger immutable_accepted_quote_invoice before update or delete on app_private.fulfillment_accepted_quote_invoices for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.quote_invoice_summary_by_quote(p_quote uuid)returns jsonb
language sql stable security invoker set search_path=''as $f$
 select jsonb_build_object('invoice_id',i.id,'invoice_number',i.invoice_number,'issued_at',i.issued_at,'total_cents',i.total_cents,
  'payment_status','unpaid','tax_status',i.tax_status,'payment_ready',false,
  'invoice_status',case when exists(with recursive newer(quote_id)as(
   select r.next_quote_id from app_private.fulfillment_quote_revisions r where r.previous_quote_id=i.quote_id
   union select r.next_quote_id from app_private.fulfillment_quote_revisions r join newer n on n.quote_id=r.previous_quote_id)
   select 1 from newer n join app_private.fulfillment_accepted_quote_invoices j on j.quote_id=n.quote_id)then 'superseded'else 'active'end)
 from app_private.fulfillment_accepted_quote_invoices i where i.quote_id=p_quote;
$f$;
revoke all on function app_private.quote_invoice_summary_by_quote(uuid)from public,anon,authenticated,service_role;

create function app_private.public_quote_invoice(p_quote uuid)returns jsonb
language sql stable security invoker set search_path=''as $f$
 select app_private.quote_invoice_summary_by_quote(p_quote)-'invoice_id';
$f$;
revoke all on function app_private.public_quote_invoice(uuid)from public,anon,authenticated,service_role;

create function app_private.create_accepted_quote_invoice(p_quote uuid,p_acceptance uuid)returns jsonb
language plpgsql security invoker set search_path=''as $f$
declare q app_private.fulfillment_client_quotes;a app_private.fulfillment_quote_acceptances;
 settings app_private.fulfillment_quote_invoice_settings;existing app_private.fulfillment_accepted_quote_invoices;
 subtotal bigint;discount bigint;shipping bigint;total bigint;seq bigint;
begin
 select * into q from app_private.fulfillment_client_quotes where id=p_quote for update;
 select * into a from app_private.fulfillment_quote_acceptances where id=p_acceptance and quote_id=p_quote;
 if q.id is null or a.id is null then raise exception 'accepted_invoice_source_unavailable'using errcode='23514';end if;
 select * into existing from app_private.fulfillment_accepted_quote_invoices where quote_id=p_quote;
 if existing.id is not null then
  if existing.acceptance_id<>p_acceptance or existing.tenant_id<>q.tenant_id or existing.snapshot is distinct from q.result then raise exception 'accepted_invoice_source_changed'using errcode='23514';end if;
  return app_private.quote_invoice_summary_by_quote(p_quote);
 end if;
 select * into settings from app_private.fulfillment_quote_invoice_settings where tenant_id=q.tenant_id for share;
 if settings.tenant_id is null or not settings.enabled or a.accepted_at<settings.enabled_from then return null;end if;
 if not app_private.company_quote_actor_available(q.actor_user_id,q.tenant_id)then raise exception 'accepted_invoice_company_unavailable'using errcode='42501';end if;
 subtotal:=(q.result->>'subtotal_cents')::bigint;discount:=coalesce((q.result->>'discount_cents')::bigint,0);
 shipping:=coalesce((q.result->>'shipping_cents')::bigint,0);total:=coalesce((q.result->>'total_cents')::bigint,subtotal);
 if subtotal is null or subtotal not between 1 and 2000000000 or discount not between 0 and subtotal-1 or shipping not between 0 and 100000000
  or total not between 1 and 2000000000 or total<>subtotal-discount+shipping or q.result->>'currency' is distinct from 'USD'
  or (select sum((l->>'line_total_cents')::bigint)from jsonb_array_elements(q.lines)l)is distinct from subtotal
  or exists(select 1 from jsonb_array_elements(q.lines)l where (l->>'line_total_cents')::bigint<>(l->>'quantity')::bigint*(l->>'unit_price_cents')::bigint)
  then raise exception 'accepted_invoice_totals_invalid'using errcode='23514';end if;
 seq:=nextval('app_private.fulfillment_quote_invoice_number_sequence');
 insert into app_private.fulfillment_accepted_quote_invoices(tenant_id,quote_id,acceptance_id,invoice_number,snapshot,subtotal_cents,discount_cents,shipping_cents,total_cents,tax_policy_snapshot)
 values(q.tenant_id,q.id,a.id,'SFI-'||lpad(seq::text,8,'0'),q.result,subtotal::integer,discount::integer,shipping::integer,total::integer,settings.category_tax_rates);
 return app_private.quote_invoice_summary_by_quote(p_quote);
end$f$;
revoke all on function app_private.create_accepted_quote_invoice(uuid,uuid)from public,anon,authenticated,service_role;

create function public.read_fulfillment_quote_invoice(p_tenant uuid,p_invoice uuid)returns jsonb
language plpgsql stable security definer set search_path=''as $f$
declare i app_private.fulfillment_accepted_quote_invoices;
begin
 perform app_private.require_company_quote_actor(p_tenant);
 select * into i from app_private.fulfillment_accepted_quote_invoices where id=p_invoice and tenant_id=p_tenant;
 if i.id is null then raise exception 'quote_invoice_unavailable'using errcode='42501';end if;
 return app_private.quote_invoice_summary_by_quote(i.quote_id)||jsonb_build_object('tenant_id',i.tenant_id,'quote_id',i.quote_id,'quote',i.snapshot,
  'subtotal_cents',i.subtotal_cents,'discount_cents',i.discount_cents,'shipping_cents',i.shipping_cents,'currency',i.currency,'generation_source',i.generation_source,'category_tax_rates',i.tax_policy_snapshot);
end$f$;
revoke all on function public.read_fulfillment_quote_invoice(uuid,uuid)from public,anon,service_role;
grant execute on function public.read_fulfillment_quote_invoice(uuid,uuid)to authenticated;

create function public.list_fulfillment_quote_invoices(p_tenant uuid)returns jsonb
language plpgsql stable security definer set search_path=''as $f$
begin
 perform app_private.require_company_quote_actor(p_tenant);
 return coalesce((select jsonb_agg(x.doc order by x.issued_at desc,x.id)from(
  select i.id,i.issued_at,app_private.quote_invoice_summary_by_quote(i.quote_id)||jsonb_build_object('tenant_id',i.tenant_id,'quote_id',i.quote_id,
   'quote_number',i.snapshot->>'quote_number','customer_name',i.snapshot->>'customer_name')doc
  from app_private.fulfillment_accepted_quote_invoices i where i.tenant_id=p_tenant order by i.issued_at desc,i.id limit 50)x),'[]'::jsonb);
end$f$;
revoke all on function public.list_fulfillment_quote_invoices(uuid)from public,anon,service_role;
grant execute on function public.list_fulfillment_quote_invoices(uuid)to authenticated;

CREATE OR REPLACE FUNCTION public.accept_emailed_fulfillment_quote(p_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l app_private.fulfillment_quote_offer_links;q app_private.fulfillment_client_quotes;a app_private.fulfillment_quote_acceptances;
begin
 if auth.role()is distinct from 'service_role'then raise exception 'quote_offer_worker_required'using errcode='42501';end if;
 if p_token_hash is null or p_token_hash!~'^[a-f0-9]{64}$'then return jsonb_build_object('state','unavailable');end if;
 select * into l from app_private.fulfillment_quote_offer_links where token_hash=p_token_hash;
 if l.token_hash is null or l.expires_at<=now()then return jsonb_build_object('state','unavailable');end if;
 select * into q from app_private.fulfillment_client_quotes where id=l.quote_id for update nowait;
 if not app_private.company_quote_actor_available(q.actor_user_id,q.tenant_id)then return jsonb_build_object('state','unavailable');end if;
 select * into a from app_private.fulfillment_quote_acceptances where quote_id=q.id;
 if a.id is not null then return jsonb_build_object('state','accepted','quote_id',q.id,'accepted_at',a.accepted_at,'newly_accepted',false);end if;
 if app_private.quote_is_deleted(q.tenant_id,q.id)or exists(select 1 from app_private.fulfillment_quote_revisions where previous_quote_id=q.id)then return jsonb_build_object('state','unavailable');end if;
 insert into app_private.fulfillment_quote_acceptances(quote_id,token_hash)values(q.id,p_token_hash)returning * into a;
 perform app_private.create_accepted_quote_invoice(q.id,a.id);
 return jsonb_build_object('state','accepted','quote_id',q.id,'accepted_at',a.accepted_at,'newly_accepted',true);
exception when lock_not_available then raise exception 'quote_acceptance_busy'using errcode='40001';end$function$
;
CREATE OR REPLACE FUNCTION public.list_fulfillment_quote_acceptances(p_tenant uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform app_private.require_company_quote_actor(p_tenant);
 return coalesce((select jsonb_agg(t.result order by t.accepted_at desc,t.quote_id)from(select a.accepted_at,a.quote_id,jsonb_build_object('quote_id',q.id,'quote_number',q.quote_number,'customer_name',q.customer_name,'accepted_at',a.accepted_at,'superseded',exists(select 1 from app_private.fulfillment_quote_revisions where previous_quote_id=q.id),'deleted',app_private.quote_is_deleted(q.tenant_id,q.id),'notification',app_private.quote_acceptance_notification_status(a.id),'invoice',app_private.quote_invoice_summary_by_quote(q.id))result from app_private.fulfillment_quote_acceptances a join app_private.fulfillment_client_quotes q on q.id=a.quote_id where q.tenant_id=p_tenant order by a.accepted_at desc,a.quote_id limit 20)t),'[]'::jsonb);
end$function$
;
CREATE OR REPLACE FUNCTION public.read_emailed_fulfillment_quote(p_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l app_private.fulfillment_quote_offer_links;q app_private.fulfillment_client_quotes;a app_private.fulfillment_quote_acceptances;safe_quote jsonb;
begin
 if auth.role()is distinct from 'service_role'then raise exception 'quote_offer_worker_required'using errcode='42501';end if;
 if p_token_hash is null or p_token_hash!~'^[a-f0-9]{64}$'then return jsonb_build_object('state','unavailable');end if;
 select * into l from app_private.fulfillment_quote_offer_links where token_hash=p_token_hash;
 if l.token_hash is null or l.expires_at<=now()then return jsonb_build_object('state','unavailable');end if;
 select * into q from app_private.fulfillment_client_quotes where id=l.quote_id;
 if not app_private.company_quote_actor_available(q.actor_user_id,q.tenant_id)then return jsonb_build_object('state','unavailable');end if;
 select * into a from app_private.fulfillment_quote_acceptances where quote_id=q.id;
 if a.id is null and(app_private.quote_is_deleted(q.tenant_id,q.id)or exists(select 1 from app_private.fulfillment_quote_revisions where previous_quote_id=q.id))then return jsonb_build_object('state','unavailable');end if;
 select jsonb_object_agg(k,v)into safe_quote from jsonb_each(q.result)as x(k,v)where k=any(array['quote_number','company_name','customer_name','notes','lines','subtotal_cents','currency','discount','shipping','shipping_extra_cents','discount_cents','shipping_cents','total_cents']);
 -- The recipient gets product descriptions and quoted amounts, never internal book/cost/source authority.
 safe_quote:=safe_quote||jsonb_build_object('lines',(select jsonb_agg(jsonb_build_object('name',x->>'name','specification',x->>'specification','units_per_pack',x->'units_per_pack','quantity',x->'quantity','unit_price_cents',x->'unit_price_cents','line_total_cents',x->'line_total_cents'))from jsonb_array_elements(q.lines)x));
 return jsonb_build_object('state',case when a.id is null then 'offered'else 'accepted'end,'quote',safe_quote,'expires_at',l.expires_at,'accepted_at',a.accepted_at,'invoice',app_private.public_quote_invoice(q.id));
end$function$
;
CREATE OR REPLACE FUNCTION public.read_fulfillment_quote_acceptance(p_tenant uuid, p_quote uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a app_private.fulfillment_quote_acceptances;
begin
 perform app_private.require_company_quote_actor(p_tenant);
 if not exists(select 1 from app_private.fulfillment_client_quotes where id=p_quote and tenant_id=p_tenant)then raise exception 'quote_unavailable'using errcode='42501';end if;
 select * into a from app_private.fulfillment_quote_acceptances where quote_id=p_quote;
 return jsonb_build_object('quote_id',p_quote,'tenant_id',p_tenant,'state',case when a.id is null then 'not_accepted'else 'accepted'end,'accepted_at',a.accepted_at,'notification',case when a.id is null then 'not_sent'else app_private.quote_acceptance_notification_status(a.id)end)||jsonb_build_object('invoice',app_private.quote_invoice_summary_by_quote(p_quote));
end$function$
;

do $enable$ declare n integer;begin
 insert into app_private.fulfillment_quote_invoice_settings(tenant_id,enabled,enabled_from,approval_reference,category_tax_rates)
 select t.id,true,clock_timestamp(),'Owner authorized automatic unpaid invoices for new quote acceptances and category tax settings; online collection remains disabled.',
 '{"peptides":0,"pharmaceuticals":0,"medical-supplies":700,"cosmetics":700,"vitamins-supplements":700}'::jsonb
 from public.tenants t where t.slug in('strada-fulfillment','strada-vitality')and t.status='active'and t.deleted_at is null;
 get diagnostics n=row_count;if n<>2 then raise exception 'quote_invoice_company_scope_changed';end if;
end $enable$;

commit;
