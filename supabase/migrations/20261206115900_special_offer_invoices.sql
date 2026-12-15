-- Staff-issued, immutable special invoices. No customer acceptance, order,
-- payment, account grant or automatic email is created. Stock reservation is
-- added by the later special-invoice-stock-reservations migration through the
-- canonical shared-stock hold routine.
begin;
create table app_private.fulfillment_special_invoices(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id),
 quote_id uuid not null unique references app_private.fulfillment_client_quotes(id),
 issued_by uuid not null references auth.users(id),request_id uuid not null,
 invoice_number text not null check(invoice_number~'^SFI-[0-9]{8}$'),
 request_input jsonb not null check(jsonb_typeof(request_input)='object'),
 promotion jsonb not null check(jsonb_typeof(promotion)='object'),
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 category_tax_rates jsonb not null check(app_private.valid_quote_invoice_tax_rates(category_tax_rates)),
 issued_at timestamptz not null default clock_timestamp(),unique(issued_by,request_id),unique(tenant_id,invoice_number)
);
alter table app_private.fulfillment_special_invoices enable row level security;
revoke all on app_private.fulfillment_special_invoices from public,anon,authenticated,service_role;
create trigger immutable_special_invoice before update or delete on app_private.fulfillment_special_invoices
 for each row execute function app_private.reject_fulfillment_immutable_change();

-- Staff-issued invoice sources cannot later be emailed for customer acceptance
-- or produce a second invoice through the accepted-quote lane.
create function app_private.reject_special_invoice_quote_reuse()returns trigger
language plpgsql security invoker set search_path=''as $f$
begin
 if exists(select 1 from app_private.fulfillment_special_invoices where quote_id=new.quote_id)
 then raise exception 'special_invoice_already_issued'using errcode='23514';end if;
 return new;
end$f$;
revoke all on function app_private.reject_special_invoice_quote_reuse()from public,anon,authenticated,service_role;
create trigger special_invoice_no_quote_email before insert on app_private.fulfillment_quote_mail_attempts
 for each row execute function app_private.reject_special_invoice_quote_reuse();
create trigger special_invoice_no_customer_acceptance before insert on app_private.fulfillment_quote_acceptances
 for each row execute function app_private.reject_special_invoice_quote_reuse();
create trigger special_invoice_no_duplicate_accepted_invoice before insert on app_private.fulfillment_accepted_quote_invoices
 for each row execute function app_private.reject_special_invoice_quote_reuse();

create function app_private.special_invoice_document(p_id uuid)returns jsonb
language sql stable security invoker set search_path=''as $f$
 select jsonb_build_object('invoice_id',i.id,'tenant_id',i.tenant_id,'actor_user_id',i.issued_by,'request_id',i.request_id,
 'invoice_number',i.invoice_number,'issued_at',i.issued_at,'generation_source','staff_special',
 'payment_status','unpaid','payment_ready',false,'tax_status','requires_review','stock_reserved',false,'payments_changed',false,
 'promotion',i.promotion,'request_input',i.request_input,'quote',i.snapshot,
 'subtotal_cents',(i.snapshot->>'subtotal_cents')::integer,'discount_cents',(i.snapshot->>'discount_cents')::integer,
 'shipping_cents',coalesce((i.snapshot->>'shipping_cents')::integer,0),'total_cents',(i.snapshot->>'total_cents')::integer,
 'category_tax_rates',i.category_tax_rates)
 from app_private.fulfillment_special_invoices i where i.id=p_id;
$f$;
revoke all on function app_private.special_invoice_document(uuid)from public,anon,authenticated,service_role;

create function public.issue_fulfillment_special_invoice(p_tenant uuid,p_book uuid,p_version integer,p_mode text,p_request uuid,p_data jsonb)returns jsonb
language plpgsql security definer set search_path=''as $f$
declare actor uuid:=app_private.require_company_quote_actor(p_tenant);settings app_private.fulfillment_quote_invoice_settings;
 prior app_private.fulfillment_special_invoices;input jsonb;setup jsonb;entry jsonb;source jsonb;price jsonb;
 lines jsonb:='[]';quote_data jsonb;source_quote jsonb;promo jsonb;idx integer;n integer;qty integer;each bigint;subtotal bigint:=0;
 packages bigint:=0;products bigint;shipping bigint:=0;extra bigint:=0;total bigint;discount bigint;key text;ident text;seen text[]:='{}';newid uuid;
begin
 if p_tenant is null or p_book is null or p_version is null or p_version<1 or p_request is null or p_mode is null or p_mode not in('retail','tier_2','top_tier')or p_data is null or jsonb_typeof(p_data)<>'object'
 or not(p_data?&array['customer_name','customer_email','notes','lines','promotion','expected_subtotal_cents','expected_total_cents','reviewed'])
 or p_data-array['customer_name','customer_email','notes','lines','promotion','expected_subtotal_cents','expected_total_cents','reviewed','named_sheet','shipping','shipping_extra_cents']<>'{}'::jsonb
 or p_data->'reviewed'<>'true'::jsonb or jsonb_typeof(p_data->'lines')<>'array' or jsonb_array_length(p_data->'lines')not between 1 and 50
 then raise exception 'special_invoice_invalid'using errcode='22023';end if;
 input:=jsonb_build_object('tenant',p_tenant,'book',p_book,'version',p_version,'mode',p_mode,'request',p_request,'data',p_data);
 perform pg_advisory_xact_lock(hashtextextended('special_invoice:'||actor::text||':'||p_request::text,0));
 select * into prior from app_private.fulfillment_special_invoices where issued_by=actor and request_id=p_request;
 if prior.id is not null then
  if prior.tenant_id<>p_tenant or prior.request_input is distinct from input then raise exception 'special_invoice_request_changed'using errcode='40001';end if;
  return app_private.special_invoice_document(prior.id);
 end if;
 select * into settings from app_private.fulfillment_quote_invoice_settings where tenant_id=p_tenant for share;
 if settings.tenant_id is null or not settings.enabled then raise exception 'special_invoice_not_enabled'using errcode='42501';end if;
 setup:=public.read_fulfillment_client_quote_setup(p_tenant);
 if setup->>'book_id' is distinct from p_book::text or (setup->>'binding_version')::integer is distinct from p_version
 then raise exception 'special_invoice_prices_changed'using errcode='40001';end if;
 if (p_mode='top_tier')is distinct from(p_data?'named_sheet')or(p_mode='top_tier'and p_data->'named_sheet' is distinct from setup->'top_tier'->'reference')
 then raise exception 'special_invoice_named_sheet_changed'using errcode='40001';end if;
 for entry in select value from jsonb_array_elements(p_data->'lines')loop
  if jsonb_typeof(entry)<>'object'or not(entry?&array['source_index','units_per_pack','quantity'])or entry-array['source_index','units_per_pack','quantity']<>'{}'::jsonb
  or jsonb_typeof(entry->'source_index')<>'number'or entry->>'source_index'!~'^(0|[1-9][0-9]{0,2})$'
  or jsonb_typeof(entry->'units_per_pack')<>'number'or entry->>'units_per_pack'not in('1','6','10','12','100')
  or jsonb_typeof(entry->'quantity')<>'number'or entry->>'quantity'!~'^[1-9][0-9]{0,3}$'
  then raise exception 'special_invoice_item_invalid'using errcode='22023';end if;
  idx:=(entry->>'source_index')::integer;n:=(entry->>'units_per_pack')::integer;qty:=(entry->>'quantity')::integer;
  ident:=idx::text||':'||n::text;if ident=any(seen)then raise exception 'special_invoice_duplicate_item'using errcode='22023';end if;seen:=array_append(seen,ident);
  source:=case p_mode when 'retail'then setup->'retail_rows'->idx when 'tier_2'then setup->'wholesale_rows'->idx else setup->'top_tier'->'rows'->idx end;
  key:=case n when 1 then 'single'when 6 then 'six'when 10 then 'ten'when 12 then 'twelve'else 'hundred'end;
  price:=case p_mode when 'tier_2'then source->'tier_2'->key else source->'prices'->key end;
  if source is null or source->>'catalog_status'='removed'or jsonb_typeof(price)is distinct from 'number'or price::text!~'^[1-9][0-9]{0,8}$'
  then raise exception 'special_invoice_approved_price_required'using errcode='22023';end if;
  each:=price::text::bigint;if each>100000000 then raise exception 'special_invoice_price_invalid'using errcode='22023';end if;
  subtotal:=subtotal+each*qty;packages:=packages+qty;
  lines:=lines||jsonb_build_array(entry||jsonb_build_object('unit_price_cents',each));
 end loop;
 if subtotal not between 1 and 2000000000 or packages<2 then raise exception 'special_invoice_bundle_invalid'using errcode='22023';end if;
 promo:=p_data->'promotion';
 if jsonb_typeof(promo)<>'object'or not(promo?&array['kind','label'])or jsonb_typeof(promo->'label')<>'string'
 or length(btrim(promo->>'label'))not between 2 and 120 or promo->>'label'~'[[:cntrl:]]'
 then raise exception 'special_invoice_promotion_invalid'using errcode='22023';end if;
 if promo->>'kind'='two_for_one' then
  if promo-array['kind','label']<>'{}'::jsonb or jsonb_array_length(lines)<>1 or packages%2<>0 then raise exception 'special_invoice_pair_required'using errcode='22023';end if;
  products:=subtotal/2;
 elsif promo->>'kind'='fixed_bundle' then
  if promo-array['kind','label','bundle_total_cents']<>'{}'::jsonb or jsonb_typeof(promo->'bundle_total_cents')is distinct from 'number'or promo->>'bundle_total_cents'!~'^[1-9][0-9]{0,9}$'
  then raise exception 'special_invoice_bundle_price_invalid'using errcode='22023';end if;
  products:=(promo->>'bundle_total_cents')::bigint;
 else raise exception 'special_invoice_promotion_invalid'using errcode='22023';end if;
 if products<1 or products>subtotal then raise exception 'special_invoice_bundle_price_invalid'using errcode='22023';end if;
 if p_data?'shipping' then
  shipping:=case p_data->>'shipping' when 'standard'then 1800 when 'wholesale'then 2400 when 'standard_rural'then 4000 else null end;
  if shipping is null then raise exception 'special_invoice_shipping_invalid'using errcode='22023';end if;
  if p_data?'shipping_extra_cents'then
   if jsonb_typeof(p_data->'shipping_extra_cents')is distinct from 'number'or p_data->>'shipping_extra_cents'!~'^(0|[1-9][0-9]{0,8})$'then raise exception 'special_invoice_shipping_invalid'using errcode='22023';end if;
   extra:=(p_data->>'shipping_extra_cents')::bigint;
  end if;
  shipping:=shipping+extra;
 elsif p_data?'shipping_extra_cents'then raise exception 'special_invoice_shipping_invalid'using errcode='22023';end if;
 total:=products+shipping;discount:=subtotal-products;
 if shipping>100000000 or total>2000000000 or p_data->'expected_subtotal_cents' is distinct from to_jsonb(subtotal)
 or p_data->'expected_total_cents' is distinct from to_jsonb(total)then raise exception 'special_invoice_totals_changed'using errcode='40001';end if;
 quote_data:=(p_data-array['promotion','expected_subtotal_cents','expected_total_cents'])||jsonb_build_object('lines',lines,'discount',jsonb_build_object('kind','amount','amount_cents',discount));
 source_quote:=public.create_fulfillment_client_quote(p_tenant,p_book,p_version,p_mode,p_request,quote_data);
 if exists(select 1 from app_private.fulfillment_quote_mail_attempts where quote_id=(source_quote->>'id')::uuid)
 or exists(select 1 from app_private.fulfillment_quote_acceptances where quote_id=(source_quote->>'id')::uuid)
 or exists(select 1 from app_private.fulfillment_accepted_quote_invoices where quote_id=(source_quote->>'id')::uuid)
 then raise exception 'special_invoice_source_already_offered'using errcode='23514';end if;
 if(source_quote->>'subtotal_cents')::bigint<>subtotal or(source_quote->>'total_cents')::bigint<>total or(source_quote->>'discount_cents')::bigint<>discount then raise exception 'special_invoice_totals_invalid'using errcode='23514';end if;
 insert into app_private.fulfillment_special_invoices(tenant_id,quote_id,issued_by,request_id,invoice_number,request_input,promotion,snapshot,category_tax_rates)
 values(p_tenant,(source_quote->>'id')::uuid,actor,p_request,'SFI-'||lpad(nextval('app_private.fulfillment_quote_invoice_number_sequence')::text,8,'0'),input,promo,source_quote,settings.category_tax_rates)returning id into newid;
 return app_private.special_invoice_document(newid);
end$f$;
revoke all on function public.issue_fulfillment_special_invoice(uuid,uuid,integer,text,uuid,jsonb)from public,anon,service_role;
grant execute on function public.issue_fulfillment_special_invoice(uuid,uuid,integer,text,uuid,jsonb)to authenticated;

create function public.read_fulfillment_special_invoice(p_tenant uuid,p_invoice uuid default null,p_request uuid default null)returns jsonb
language plpgsql stable security definer set search_path=''as $f$
declare actor uuid:=app_private.require_company_quote_actor(p_tenant);foundid uuid;
begin
 if(p_invoice is null)=(p_request is null)then raise exception 'special_invoice_selector_invalid'using errcode='22023';end if;
 select id into foundid from app_private.fulfillment_special_invoices where tenant_id=p_tenant
 and((p_invoice is not null and id=p_invoice)or(p_request is not null and request_id=p_request and issued_by=actor));
 if foundid is null then raise exception 'special_invoice_unavailable'using errcode='42501';end if;
 return app_private.special_invoice_document(foundid);
end$f$;
revoke all on function public.read_fulfillment_special_invoice(uuid,uuid,uuid)from public,anon,service_role;
grant execute on function public.read_fulfillment_special_invoice(uuid,uuid,uuid)to authenticated;

create function public.list_fulfillment_special_invoices(p_tenant uuid,p_query text default '')returns jsonb
language plpgsql stable security definer set search_path=''as $f$
begin
 perform app_private.require_company_quote_actor(p_tenant);
 if p_query is null or length(p_query)>100 then raise exception 'special_invoice_search_invalid'using errcode='22023';end if;
 return coalesce((select jsonb_agg(app_private.special_invoice_document(x.id)order by x.issued_at desc,x.id desc)from(
 select i.id,i.issued_at from app_private.fulfillment_special_invoices i where i.tenant_id=p_tenant
 and(strpos(lower(i.invoice_number||' '||(i.snapshot->>'customer_name')||' '||(i.promotion->>'label')),lower(btrim(p_query)))>0)
 order by i.issued_at desc,i.id desc limit 50)x),'[]'::jsonb);
end$f$;
revoke all on function public.list_fulfillment_special_invoices(uuid,text)from public,anon,service_role;
grant execute on function public.list_fulfillment_special_invoices(uuid,text)to authenticated;
commit;


