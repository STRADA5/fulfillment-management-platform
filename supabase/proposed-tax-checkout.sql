-- Consume only a persisted, actor-authorized review. No caller supplies tax.
-- Historical records and unconfigured businesses retain their original path.
begin;
create table app_private.fulfillment_checkout_tax(
 job_id uuid primary key references app_private.fulfillment_tax_jobs(id),
 tenant_id uuid not null references public.tenants(id),
 quote_id uuid unique references public.pos_quotes(id),
 order_id uuid unique references public.orders(id),
 created_at timestamptz not null default clock_timestamp(),
 check((quote_id is null)<>(order_id is null))
);
alter table app_private.fulfillment_checkout_tax enable row level security;
revoke all on app_private.fulfillment_checkout_tax from public,anon,authenticated,service_role;
create trigger immutable_checkout_tax before update or delete on app_private.fulfillment_checkout_tax for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.require_current_tax_review(p_kind text,p_scope uuid,p_input jsonb,p_request uuid)returns jsonb
language plpgsql set search_path='' as $$declare actor uuid:=app_private.require_fulfillment_actor();j app_private.fulfillment_tax_jobs;r jsonb;current_source jsonb;begin
 perform app_private.tax_review_scope_tenant(p_kind,p_scope,p_input);
 select * into j from app_private.fulfillment_tax_jobs where actor_id=actor and scope_kind=p_kind and scope_id=p_scope and request_id=p_request for share;
 if j.id is null or j.input<>p_input then raise exception 'tax_original_review_required' using errcode='23514';end if;
 select receipt into r from app_private.fulfillment_tax_results where job_id=j.id;
 if r is null then raise exception 'tax_calculation_pending' using errcode='23514';end if;
 if j.expires_at<=now()or(r->>'expires_at')::timestamptz<=now()then raise exception 'tax_review_expired' using errcode='40001';end if;
 current_source:=app_private.current_commerce_tax_source(p_kind,p_scope,p_input,p_request);
 if current_source<>j.source then raise exception 'tax_review_changed' using errcode='40001';end if;
 return jsonb_build_object('job_id',j.id,'source',j.source,'receipt',r);
end$$;
revoke all on function app_private.require_current_tax_review(text,uuid,jsonb,uuid) from public,anon,authenticated,service_role;

-- Automatic calculations can have multiple effective rates. NULL is honest;
-- a deferred proof below requires the original Stripe calculation for it.
alter table public.pos_quotes alter column tax_rate_millionths drop not null;
create function app_private.assert_checkout_tax_proof()returns trigger
language plpgsql security definer set search_path='' as $$declare j app_private.fulfillment_tax_jobs;r jsonb;q public.pos_quotes;o public.orders;begin
 select * into j from app_private.fulfillment_tax_jobs where id=new.job_id;
 select receipt into r from app_private.fulfillment_tax_results where job_id=new.job_id;
 if j.id is null or r is null or new.tenant_id<>j.tenant_id then raise exception 'checkout_tax_proof_required' using errcode='23514';end if;
 if new.quote_id is not null then
  select * into q from public.pos_quotes where id=new.quote_id;
  if j.scope_kind<>'pos' or q.client_tenant_id<>j.tenant_id or q.actor_user_id<>j.actor_id or q.request_id<>j.request_id
  or (q.subtotal_cents-q.discount_cents,q.tax_cents,q.total_cents,q.tax_rate_millionths)
  is distinct from ((r->>'subtotal_cents')::integer,(r->>'tax_cents')::integer,(r->>'total_cents')::integer,(r->>'manual_rate_millionths')::integer)
  then raise exception 'checkout_tax_proof_mismatch' using errcode='23514';end if;
 else
  select * into o from public.orders where id=new.order_id;
  if j.scope_kind not in('supplier','backorder')or o.tenant_id<>j.tenant_id
  or (o.subtotal_cents,o.shipping_cents,o.tax_cents,o.total_cents,o.sales_tax_rate_millionths)
  is distinct from ((r->>'subtotal_cents')::integer,(r->>'shipping_cents')::integer,(r->>'tax_cents')::integer,(r->>'total_cents')::integer,(r->>'manual_rate_millionths')::integer)
  then raise exception 'checkout_tax_proof_mismatch' using errcode='23514';end if;
 end if;
 return null;
end$$;
revoke all on function app_private.assert_checkout_tax_proof() from public,anon,authenticated,service_role;
create constraint trigger exact_checkout_tax after insert on app_private.fulfillment_checkout_tax deferrable initially deferred for each row execute function app_private.assert_checkout_tax_proof();

create function app_private.guard_configured_tax_checkout()returns trigger
language plpgsql security definer set search_path='' as $$declare tenant uuid;begin
 tenant:=(to_jsonb(new)->>case when tg_table_name='pos_quotes'then 'client_tenant_id'else 'tenant_id'end)::uuid;
 if tg_table_name='pos_quotes' then
  if (new.tax_rate_millionths is null or (app_private.current_fulfillment_tax_profile(tenant)->>'version')::integer>0)
  and not exists(select 1 from app_private.fulfillment_checkout_tax where quote_id=new.id and tenant_id=tenant)then raise exception 'tax_review_checkout_required' using errcode='23514';end if;
 elsif (app_private.current_fulfillment_tax_profile(tenant)->>'version')::integer>0
 and not exists(select 1 from app_private.fulfillment_checkout_tax where order_id=new.id and tenant_id=tenant)
 and not exists(select 1 from public.pos_sales s join app_private.fulfillment_checkout_tax t on t.quote_id=s.quote_id and t.tenant_id=s.client_tenant_id where s.order_id=new.id and s.client_tenant_id=tenant)
 then raise exception 'tax_review_checkout_required' using errcode='23514';end if;
 return null;
end$$;
revoke all on function app_private.guard_configured_tax_checkout() from public,anon,authenticated,service_role;
create constraint trigger require_configured_quote_tax after insert on public.pos_quotes deferrable initially deferred for each row execute function app_private.guard_configured_tax_checkout();
create constraint trigger require_configured_order_tax after insert on public.orders deferrable initially deferred for each row execute function app_private.guard_configured_tax_checkout();

do $pos_tax$
declare definition text;start_at integer;end_at integer;old_text text;new_text text;begin
 definition:=pg_get_functiondef('public.pos_quote_v4(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid)'::regprocedure);
 definition:=replace(definition,'FUNCTION public.pos_quote_v4(','FUNCTION public.pos_quote_v5(');
 definition:=replace(definition,'''pos_quote_v4''','''pos_quote_v5''');
 definition:=replace(definition,'  taxable integer;','  tax_review jsonb; tax_input jsonb; original_quote public.pos_quotes; taxable integer;');
 old_text:='  select * into tenant from public.tenants where id = p_client and deleted_at is null;';
 start_at:=position(old_text in definition);end_at:=position('  if p_discount > 0' in definition);
 if start_at=0 or end_at<=start_at then raise exception 'tax_checkout_pos_setup_drift';end if;
 new_text:=$new$  tax_input:=jsonb_build_object('register',p_register,'location',p_location,'method',p_method,'region',p_region,'lines',p_lines,'discount',p_discount,'customer',p_customer,'organization',p_organization);
  if (app_private.current_fulfillment_tax_profile(p_client)->>'version')::integer=0 then
   return public.pos_quote_v4(p_client,p_register,p_location,p_method,p_country,p_region,p_lines,p_discount,p_customer,p_organization,p_request);
  end if;
  -- Exact retries return the original quote after checking current access above.
  select q.* into original_quote from app_private.fulfillment_checkout_tax t join app_private.fulfillment_tax_jobs j on j.id=t.job_id join public.pos_quotes q on q.id=t.quote_id
  where j.actor_id=actor and j.scope_kind='pos' and j.scope_id=p_client and j.request_id=p_request;
  if original_quote.id is not null then
   if not exists(select 1 from app_private.fulfillment_tax_jobs where actor_id=actor and scope_kind='pos'and scope_id=p_client and request_id=p_request and input=tax_input)then raise exception 'tax_original_review_required' using errcode='23505';end if;
   return jsonb_build_object('quote_id',original_quote.id,'version',original_quote.version,'expires_at',original_quote.expires_at,'currency','USD','organization_account_id',original_quote.organization_account_id,'organization_pricing_tier',original_quote.organization_pricing_tier,'subtotal_cents',original_quote.subtotal_cents,'discount_cents',original_quote.discount_cents,'tax_cents',original_quote.tax_cents,'total_cents',original_quote.total_cents);
  end if;
  tax_review:=app_private.require_current_tax_review('pos',p_client,tax_input,p_request);
  select * into tenant from public.tenants where id=p_client and status='active' and deleted_at is null;
$new$;
 definition:=substring(definition from 1 for start_at-1)||new_text||substring(definition from end_at);
 old_text:='  item_tax_result:=app_private.calculate_inventory_item_tax(p_client,p_region,item_tax_input,p_discount);';
 new_text:=$new$  item_tax_result:=jsonb_build_object('subtotal_cents',subtotal,'discount_cents',p_discount,'taxable_amount_cents',
   (select coalesce(sum((l->>'amount_cents')::integer),0)from jsonb_array_elements(tax_review->'source'->'lines')l where l->>'tax_treatment'='taxable'),
   'tax_rate_millionths',tax_review->'receipt'->'manual_rate_millionths','tax_cents',tax_review->'receipt'->'tax_cents','total_cents',tax_review->'receipt'->'total_cents',
   'policy_snapshot',(select jsonb_agg(jsonb_build_object('product_id',l->'product_id','line_total_cents',l->'line_total_cents'))from jsonb_array_elements(item_tax_input)l));$new$;
 if position(old_text in definition)=0 then raise exception 'tax_checkout_pos_calculation_drift';end if;definition:=replace(definition,old_text,new_text);
 old_text:='    now() + interval ''30 minutes'', p_request';new_text:='    (tax_review->''receipt''->>''expires_at'')::timestamptz, p_request';
 if position(old_text in definition)=0 then raise exception 'tax_checkout_pos_expiry_drift';end if;definition:=replace(definition,old_text,new_text);
 old_text:='  insert into app_private.fulfillment_pos_item_tax_snapshots(quote_id,client_tenant_id,calculation)values(quote.id,p_client,item_tax_result);';
 if position(old_text in definition)=0 then raise exception 'tax_checkout_pos_snapshot_drift';end if;
 definition:=replace(definition,old_text,old_text||E'\n  insert into app_private.fulfillment_checkout_tax(job_id,tenant_id,quote_id)values((tax_review->>''job_id'')::uuid,p_client,quote.id);');
 execute definition;
end $pos_tax$;
revoke all on function public.pos_quote_v5(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function public.pos_quote_v5(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid)to authenticated;

do $supplier_tax$
declare definition text;old_text text;new_text text;begin
 definition:=pg_get_functiondef('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)'::regprocedure);
 definition:=replace(definition,'  tax integer;','  tax_review jsonb; tax integer;');
 old_text:='  tax := ((subtotal::bigint * account.tax_basis_points + 5000) / 10000)::integer;';
 new_text:=$new$  if (app_private.current_fulfillment_tax_profile(account.tenant_id)->>'version')::integer=0 then
   tax:=((subtotal::bigint*account.tax_basis_points+5000)/10000)::integer;
  else
   tax_review:=app_private.require_current_tax_review('supplier',account.id,jsonb_build_object('lines',p_lines,'notes',p_notes,'portal',portal.slug),p_request);
   tax:=(tax_review->'receipt'->>'tax_cents')::integer;
  end if;$new$;
 if position(old_text in definition)=0 then raise exception 'tax_checkout_supplier_calculation_drift';end if;definition:=replace(definition,old_text,new_text);
 old_text:='    subtotal, 0, subtotal, tax, shipping, total, account.tax_basis_points * 100,';
 new_text:='    subtotal, 0, subtotal, tax, shipping, total, case when tax_review is null then account.tax_basis_points*100 else (tax_review->''receipt''->>''manual_rate_millionths'')::integer end,';
 if position(old_text in definition)=0 then raise exception 'tax_checkout_supplier_rate_drift';end if;definition:=replace(definition,old_text,new_text);
 old_text:='  if not found then raise exception ''bulk_buyer_address_unavailable'' using errcode = ''23514''; end if;';
 if position(old_text in definition)=0 then raise exception 'tax_checkout_supplier_order_drift';end if;
 definition:=replace(definition,old_text,old_text||E'\n  if tax_review is not null then insert into app_private.fulfillment_checkout_tax(job_id,tenant_id,order_id)values((tax_review->>''job_id'')::uuid,account.tenant_id,order_id);end if;');
 execute definition;
end $supplier_tax$;

do $backorder_tax$
declare definition text;old_text text;new_text text;begin
 definition:=pg_get_functiondef('app_private.supplier_backorder_review(uuid,jsonb)'::regprocedure);
 old_text:='supplier_backorder_review(p_account uuid, p_selection jsonb)';
 if position(old_text in definition)=0 then raise exception 'tax_checkout_backorder_signature_drift';end if;
 definition:=replace(definition,old_text,'supplier_backorder_tax_review(p_account uuid,p_selection jsonb,p_request uuid)');
 definition:=replace(definition,' review jsonb;catalog jsonb;',' tax_review jsonb; review jsonb;catalog jsonb;');
 old_text:=' tax:=round(subtotal::numeric*account.tax_basis_points/10000);';
 new_text:=$new$ if (app_private.current_fulfillment_tax_profile(account.tenant_id)->>'version')::integer=0 then
  tax:=round(subtotal::numeric*account.tax_basis_points/10000);
 else
  tax_review:=app_private.require_current_tax_review('backorder',account.id,jsonb_build_object('selection',p_selection),p_request);
  tax:=(tax_review->'receipt'->>'tax_cents')::integer;
 end if;$new$;
 if position(old_text in definition)=0 then raise exception 'tax_checkout_backorder_calculation_drift';end if;definition:=replace(definition,old_text,new_text);
 execute definition;
 -- Fail installation if the complete published backorder flow is absent.
 if to_regprocedure('public.supplier_backorder_checkout(uuid,uuid,text,jsonb)')is null then raise exception 'tax_backorder_migration_required';end if;
  definition:=pg_get_functiondef('public.supplier_backorder_checkout(uuid,uuid,text,jsonb)'::regprocedure);
  definition:=replace(definition,'app_private.supplier_backorder_review(p_account,p_payload->''selection'')','app_private.supplier_backorder_tax_review(p_account,p_payload->''selection'',p_request)');
  definition:=replace(definition,'app_private.supplier_backorder_review(p_account,p_payload)','app_private.supplier_backorder_tax_review(p_account,p_payload,p_request)');
  old_text:='   subtotal_cents,shipping_cents,tax_cents,total_cents,shipping_address,notes)';
  new_text:='   subtotal_cents,shipping_cents,tax_cents,total_cents,sales_tax_rate_millionths,shipping_address,notes)';
  if position(old_text in definition)=0 then raise exception 'tax_checkout_backorder_order_drift';end if;definition:=replace(definition,old_text,new_text);
  old_text:='   jsonb_build_object(''name'',coalesce(a.name,account.name),';
  new_text:=$new$   (select (r.receipt->>'manual_rate_millionths')::integer from app_private.fulfillment_tax_jobs j join app_private.fulfillment_tax_results r on r.job_id=j.id where j.actor_id=actor and j.scope_kind='backorder'and j.scope_id=p_account and j.request_id=p_request),
   jsonb_build_object('name',coalesce(a.name,account.name),$new$;
  if position(old_text in definition)=0 then raise exception 'tax_checkout_backorder_rate_drift';end if;definition:=replace(definition,old_text,new_text);
  old_text:='  if not found then raise exception ''backorder_address_unavailable'' using errcode=''23514'';end if;';
  new_text:=old_text||$new$
  if (app_private.current_fulfillment_tax_profile(account.tenant_id)->>'version')::integer>0 then
   insert into app_private.fulfillment_checkout_tax(job_id,tenant_id,order_id)
   select j.id,j.tenant_id,order_key from app_private.fulfillment_tax_jobs j where j.actor_id=actor and j.scope_kind='backorder'and j.scope_id=p_account and j.request_id=p_request;
   if not found then raise exception 'tax_original_review_required' using errcode='23514';end if;
  end if;$new$;
  if position(old_text in definition)=0 then raise exception 'tax_checkout_backorder_binding_drift';end if;definition:=replace(definition,old_text,new_text);
  execute definition;
end $backorder_tax$;
revoke all on function app_private.supplier_backorder_tax_review(uuid,jsonb,uuid)from public,anon,authenticated,service_role;

create function app_private.guard_tax_payment_mode()returns trigger
language plpgsql security definer set search_path='' as $$declare receipt jsonb;mode text;begin
 select r.receipt into receipt from app_private.fulfillment_checkout_tax t join app_private.fulfillment_tax_results r on r.job_id=t.job_id
 where t.tenant_id=new.tenant_id and (t.order_id=new.order_id or exists(select 1 from public.pos_sales s where s.quote_id=t.quote_id and s.order_id=new.order_id and s.client_tenant_id=new.tenant_id));
 if receipt->>'engine'='stripe_tax'then
  if new.provider_type='cash'then mode:='live';else select environment into mode from public.payment_providers where id=new.provider_id and tenant_id=new.tenant_id and deleted_at is null;end if;
  if mode is distinct from receipt->>'environment'then raise exception 'tax_payment_environment_mismatch' using errcode='23514';end if;
 end if;
 return new;
end$$;
revoke all on function app_private.guard_tax_payment_mode()from public,anon,authenticated,service_role;
create trigger require_tax_payment_mode before insert on public.payment_transactions for each row execute function app_private.guard_tax_payment_mode();
commit;
