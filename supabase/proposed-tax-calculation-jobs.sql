-- Persisted actor-authorized reviews. External API work attests evidence only;
-- it cannot create a user, change membership, set prices or authorize an order.
begin;
create table app_private.fulfillment_tax_jobs(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id),actor_id uuid not null references auth.users(id),
 scope_kind text not null check(scope_kind in('pos','supplier','backorder')),scope_id uuid not null,request_id uuid not null,
 input jsonb not null,source jsonb not null,source_hash text not null check(source_hash~'^[a-f0-9]{64}$'),
 created_at timestamptz not null default clock_timestamp(),expires_at timestamptz not null,
 unique(actor_id,scope_kind,scope_id,request_id),check(expires_at>created_at and expires_at<=created_at+interval '30 minutes')
);
create table app_private.fulfillment_tax_results(
 job_id uuid primary key references app_private.fulfillment_tax_jobs(id),receipt jsonb not null,
 attestation text not null check(attestation in('manual_database','stripe_tax_server')),created_at timestamptz not null default clock_timestamp()
);
alter table app_private.fulfillment_tax_jobs enable row level security;
alter table app_private.fulfillment_tax_results enable row level security;
revoke all on app_private.fulfillment_tax_jobs,app_private.fulfillment_tax_results from public,anon,authenticated,service_role;
create trigger immutable_tax_job before update or delete on app_private.fulfillment_tax_jobs for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger immutable_tax_result before update or delete on app_private.fulfillment_tax_results for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.tax_review_scope_tenant(p_kind text,p_scope uuid,p_input jsonb)returns uuid
language plpgsql set search_path='' as $$declare actor uuid:=app_private.require_fulfillment_actor();account public.bulk_buyer_accounts;begin
 if auth.role()<>'authenticated' then raise exception 'tax_review_access_required' using errcode='42501';end if;
 if p_kind='pos' then
  if not app_private.can_operate_pos_register(actor,(p_input->>'register')::uuid)or not exists(select 1 from public.pos_registers where id=(p_input->>'register')::uuid and client_tenant_id=p_scope and location_id=(p_input->>'location')::uuid and status='active')then raise exception 'tax_review_access_required' using errcode='42501';end if;
  return p_scope;
 elsif p_kind in('supplier','backorder')then
  perform app_private.require_customer_portal_actor();select * into account from public.bulk_buyer_accounts where id=p_scope;
  perform app_private.require_buyer_account_access(account);return account.tenant_id;
 end if;
 raise exception 'tax_review_lane_invalid' using errcode='22023';
end$$;
revoke all on function app_private.tax_review_scope_tenant(text,uuid,jsonb) from public,anon,authenticated,service_role;

create function app_private.current_commerce_tax_source(p_kind text,p_scope uuid,p_input jsonb,p_request uuid)returns jsonb
language plpgsql set search_path='' as $$declare source jsonb;total integer:=0;begin
 if p_kind='pos' then
  source:=app_private.prepare_pos_tax_source(p_scope,(p_input->>'register')::uuid,(p_input->>'location')::uuid,p_input->>'method','US',p_input->>'region',p_input->'lines',(p_input->>'discount')::integer,p_input->'customer',(p_input->>'organization')::uuid,p_request);
 elsif p_kind='supplier' then
  select (payload->>'expected_total')::integer into total from app_private.customer_order_intents where account_id=p_scope and request_id=p_request and actor_user_id=auth.uid();
  source:=app_private.prepare_supplier_tax_source(p_request,p_scope,p_input->'lines',coalesce(total,0),p_input->>'notes');
  if source->'commerce_context'->>'portal' is distinct from p_input->>'portal' then raise exception 'tax_review_portal_changed' using errcode='40001';end if;
 elsif p_kind='backorder' then source:=app_private.prepare_backorder_tax_source(p_scope,p_input->'selection',p_request);
 else raise exception 'tax_review_lane_invalid' using errcode='22023';end if;
 if source->>'schema_version' is distinct from '1' or source->>'request_id' is distinct from p_request::text then raise exception 'tax_review_original_order_required' using errcode='23514';end if;
 return source;
end$$;
revoke all on function app_private.current_commerce_tax_source(text,uuid,jsonb,uuid) from public,anon,authenticated,service_role;

create function app_private.manual_tax_job_receipt(j app_private.fulfillment_tax_jobs)returns jsonb
language plpgsql set search_path='' as $$declare line jsonb;lines jsonb:='[]';subtotal bigint:=0;tax bigint:=0;line_tax bigint;shipping_tax bigint;rate integer;begin
 rate:=(j.source->'profile'->>'manual_rate_millionths')::integer;
 if j.source->'profile'->>'engine'<>'manual' or rate not between 1 and 1000000 then raise exception 'tax_manual_settings_required' using errcode='23514';end if;
 for line in select * from jsonb_array_elements(j.source->'lines')loop
  if line->>'tax_treatment' not in('taxable','exempt')or(line->>'tax_treatment'='exempt'and nullif(line->>'exemption_reference','')is null)then raise exception 'tax_product_treatment_required' using errcode='23514';end if;
  subtotal:=subtotal+(line->>'amount_cents')::bigint;
  line_tax:=case when line->>'tax_treatment'='taxable' then ((line->>'amount_cents')::bigint*rate+500000)/1000000 else 0 end;tax:=tax+line_tax;
  lines:=lines||jsonb_build_array(jsonb_build_object('reference',line->'reference','amount_cents',line->'amount_cents','tax_cents',line_tax,'tax_code',line->'tax_code','reasons',jsonb_build_array(case when line->>'tax_treatment'='taxable' then 'manual_taxable'else 'reviewed_product_exemption'end)));
 end loop;
 shipping_tax:=case when (j.source->'profile'->>'shipping_taxable')::boolean then ((j.source->>'shipping_cents')::bigint*rate+500000)/1000000 else 0 end;tax:=tax+shipping_tax;
 if subtotal+(j.source->>'shipping_cents')::bigint+tax>2000000000 then raise exception 'tax_total_out_of_range' using errcode='22003';end if;
 return jsonb_build_object('engine','manual','tenant_id',j.tenant_id,'job_id',j.id,'source_hash',j.source_hash,'provider_id',null,'merchant_account_id',null,'environment',null,'calculation_id',null,
 'expires_at',j.expires_at,'provider_expires_at',null,'currency','USD','subtotal_cents',subtotal,'shipping_cents',j.source->'shipping_cents','tax_cents',tax,'total_cents',subtotal+(j.source->>'shipping_cents')::bigint+tax,
 'manual_rate_millionths',rate,'lines',lines,'shipping_tax_cents',shipping_tax,'not_collecting',false);
end$$;
revoke all on function app_private.manual_tax_job_receipt(app_private.fulfillment_tax_jobs) from public,anon,authenticated,service_role;

create function app_private.tax_job_public_view(j app_private.fulfillment_tax_jobs)returns jsonb
language plpgsql stable set search_path='' as $$declare r jsonb;lines jsonb;begin
 select receipt into r from app_private.fulfillment_tax_results where job_id=j.id;
 select jsonb_agg(jsonb_build_object('reference',l->'reference','name',l->'name','sku',l->'sku','quantity',l->'quantity','amount_cents',l->'amount_cents',
 'tax_cents',(select t->'tax_cents' from jsonb_array_elements(r->'lines')t where t->>'reference'=l->>'reference'))order by l->>'reference')into lines from jsonb_array_elements(j.source->'lines')l;
 return jsonb_build_object('status',case when j.expires_at<=now() then 'expired'when r is null then 'prepared'else 'calculated'end,'tenant_id',j.tenant_id,'actor_id',j.actor_id,
 'scope_kind',j.scope_kind,'scope_id',j.scope_id,'request_id',j.request_id,'job_id',j.id,'source_hash',j.source_hash,'engine',j.source->'profile'->'engine','expires_at',j.expires_at,
 'currency','USD','lines',coalesce(lines,'[]'::jsonb),'subtotal_cents',(select sum((l->>'amount_cents')::bigint)from jsonb_array_elements(j.source->'lines')l),'shipping_cents',j.source->'shipping_cents',
 'tax_cents',r->'tax_cents','total_cents',r->'total_cents','not_collecting',coalesce((r->>'not_collecting')::boolean,false));
end$$;
revoke all on function app_private.tax_job_public_view(app_private.fulfillment_tax_jobs) from public,anon,authenticated,service_role;

create function public.prepare_fulfillment_tax_review(p_kind text,p_scope uuid,p_input jsonb,p_request uuid)returns jsonb
language plpgsql security definer set search_path='' as $$declare actor uuid:=app_private.require_fulfillment_actor();tenant uuid;source jsonb;j app_private.fulfillment_tax_jobs;created timestamptz:=clock_timestamp();begin
 if p_request is null or p_scope is null or p_input is null or jsonb_typeof(p_input)<>'object' or pg_column_size(p_input)>65536 then raise exception 'tax_review_input_invalid' using errcode='22023';end if;
 if p_kind='pos' then
  if not(p_input ?& array['register','location','method','region','lines','discount','customer','organization'])or p_input-array['register','location','method','region','lines','discount','customer','organization']<>'{}'::jsonb then raise exception 'tax_review_input_invalid' using errcode='22023';end if;
 elsif p_kind='supplier' then
  if not(p_input ?& array['lines','notes','portal'])or p_input-array['lines','notes','portal']<>'{}'::jsonb then raise exception 'tax_review_input_invalid' using errcode='22023';end if;
 elsif p_kind='backorder' then
  if not(p_input ? 'selection')or p_input-array['selection']<>'{}'::jsonb then raise exception 'tax_review_input_invalid' using errcode='22023';end if;
 else raise exception 'tax_review_lane_invalid' using errcode='22023';end if;
 tenant:=app_private.tax_review_scope_tenant(p_kind,p_scope,p_input);
 perform pg_advisory_xact_lock(hashtextextended('tax-review-request:'||actor::text||':'||p_kind||':'||p_scope::text||':'||p_request::text,0));
 select * into j from app_private.fulfillment_tax_jobs where actor_id=actor and scope_kind=p_kind and scope_id=p_scope and request_id=p_request;
 if j.id is not null then
  if j.input<>p_input then raise exception 'tax_review_request_conflict' using errcode='23505';end if;
  return app_private.tax_job_public_view(j);
 end if;
 if (app_private.current_fulfillment_tax_profile(tenant)->>'version')::integer=0 then
  return jsonb_build_object('status','legacy','tenant_id',tenant,'actor_id',actor,'scope_kind',p_kind,'scope_id',p_scope,'request_id',p_request);
 end if;
 source:=app_private.current_commerce_tax_source(p_kind,p_scope,p_input,p_request);
 if source->>'tenant_id'<>tenant::text or source->>'actor_id'<>actor::text then raise exception 'tax_review_scope_changed' using errcode='42501';end if;
 insert into app_private.fulfillment_tax_jobs(tenant_id,actor_id,scope_kind,scope_id,request_id,input,source,source_hash,created_at,expires_at)
 values(tenant,actor,p_kind,p_scope,p_request,p_input,source,encode(extensions.digest(convert_to(source::text,'UTF8'),'sha256'),'hex'),created,created+interval '20 minutes')returning * into j;
 if source->'profile'->>'engine'='manual'then insert into app_private.fulfillment_tax_results(job_id,receipt,attestation)values(j.id,app_private.manual_tax_job_receipt(j),'manual_database');end if;
 insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id,metadata)values(tenant,actor,'tax_review_prepared',j.id,jsonb_build_object('scope_kind',p_kind,'scope_id',p_scope,'engine',source->'profile'->'engine'));
 return app_private.tax_job_public_view(j);
end$$;

create function public.read_fulfillment_tax_review(p_kind text,p_scope uuid,p_request uuid)returns jsonb
language plpgsql security definer set search_path='' as $$declare actor uuid:=app_private.require_fulfillment_actor();j app_private.fulfillment_tax_jobs;begin
 select * into j from app_private.fulfillment_tax_jobs where actor_id=actor and scope_kind=p_kind and scope_id=p_scope and request_id=p_request;
 if j.id is null then raise exception 'tax_review_not_found' using errcode='42501';end if;
 perform app_private.tax_review_scope_tenant(p_kind,p_scope,j.input);return app_private.tax_job_public_view(j);
end$$;

create function public.read_tax_calculation_job_service(p_job uuid)returns jsonb
language plpgsql security definer set search_path='' as $$declare j app_private.fulfillment_tax_jobs;begin
 if auth.role()<>'service_role'then raise exception 'tax_service_required' using errcode='42501';end if;
 select * into j from app_private.fulfillment_tax_jobs where id=p_job;
 if j.id is null then raise exception 'tax_review_not_found' using errcode='42501';end if;
 if not exists(select 1 from auth.users where id=j.actor_id and deleted_at is null and(banned_until is null or banned_until<=now()))then raise exception 'tax_review_access_required' using errcode='42501';end if;
 if j.scope_kind='pos' then
  if not app_private.can_operate_pos_register(j.actor_id,(j.input->>'register')::uuid)then raise exception 'tax_review_access_required' using errcode='42501';end if;
 elsif not exists(select 1 from public.bulk_buyer_members m join public.bulk_buyer_accounts a on a.id=m.account_id join public.tenants t on t.id=a.tenant_id
  where m.account_id=j.scope_id and m.user_id=j.actor_id and m.active and a.active and t.status='active' and t.deleted_at is null)then raise exception 'tax_review_access_required' using errcode='42501';end if;
 if app_private.current_fulfillment_tax_profile(j.tenant_id)<>j.source->'profile' then raise exception 'tax_review_settings_changed' using errcode='40001';end if;
 return jsonb_build_object('job_id',j.id,'source_hash',j.source_hash,'source',j.source,'created_at',j.created_at,'expires_at',j.expires_at);
end$$;

create function public.seal_stripe_tax_calculation(p_job uuid,p_receipt jsonb)returns boolean
language plpgsql security definer set search_path='' as $$declare j app_private.fulfillment_tax_jobs;prior jsonb;line jsonb;source_line jsonb;subtotal bigint:=0;tax bigint:=0;seen text[]:='{}';begin
 if auth.role()<>'service_role'then raise exception 'tax_service_required' using errcode='42501';end if;
 select * into j from app_private.fulfillment_tax_jobs where id=p_job for update;
 if j.id is null or j.source->'profile'->>'engine'<>'stripe_tax' then raise exception 'tax_review_not_found' using errcode='42501';end if;
 select receipt into prior from app_private.fulfillment_tax_results where job_id=p_job;
 if prior is not null then if prior<>p_receipt then raise exception 'tax_calculation_result_conflict' using errcode='23505';end if;return true;end if;
 if j.expires_at<=now()or p_receipt is null or jsonb_typeof(p_receipt)<>'object'
 or not(p_receipt ?& array['engine','tenant_id','job_id','source_hash','provider_id','merchant_account_id','environment','calculation_id','expires_at','provider_expires_at','currency','subtotal_cents','shipping_cents','tax_cents','total_cents','manual_rate_millionths','lines','shipping_tax_cents','not_collecting'])
 or p_receipt-array['engine','tenant_id','job_id','source_hash','provider_id','merchant_account_id','environment','calculation_id','expires_at','provider_expires_at','currency','subtotal_cents','shipping_cents','tax_cents','total_cents','manual_rate_millionths','lines','shipping_tax_cents','not_collecting']<>'{}'::jsonb
 or exists(select 1 from jsonb_each(p_receipt)e where e.key in('engine','tenant_id','job_id','source_hash','provider_id','merchant_account_id','environment','calculation_id','expires_at','provider_expires_at','currency')and jsonb_typeof(e.value)<>'string')
 or jsonb_typeof(p_receipt->'not_collecting')is distinct from 'boolean'
 or p_receipt->>'engine' is distinct from 'stripe_tax' or p_receipt->>'tenant_id' is distinct from j.tenant_id::text or p_receipt->>'job_id' is distinct from j.id::text
 or p_receipt->>'source_hash' is distinct from j.source_hash or p_receipt->>'provider_id' is distinct from j.source->'profile'->>'stripe_provider_id'
 or p_receipt->>'environment' is distinct from j.source->'profile'->>'stripe_environment' or p_receipt->>'currency' is distinct from 'USD'
 or p_receipt->>'calculation_id'!~'^taxcalc_[A-Za-z0-9]+$' or p_receipt->>'merchant_account_id'!~'^acct_[A-Za-z0-9]+$'
 or p_receipt->'manual_rate_millionths' is distinct from 'null'::jsonb or jsonb_typeof(p_receipt->'lines')is distinct from 'array'
 or jsonb_array_length(p_receipt->'lines')<>jsonb_array_length(j.source->'lines')or (p_receipt->>'expires_at')::timestamptz>j.expires_at
 or (p_receipt->>'expires_at')::timestamptz<=now()or(p_receipt->>'provider_expires_at')::timestamptz<(p_receipt->>'expires_at')::timestamptz then raise exception 'tax_calculation_result_invalid' using errcode='23514';end if;
 if not exists(select 1 from public.payment_providers where id=(p_receipt->>'provider_id')::uuid and tenant_id=j.tenant_id and external_account_id=p_receipt->>'merchant_account_id' and environment=p_receipt->>'environment' and provider_type in('stripe_direct','stripe_connect') and deleted_at is null)then raise exception 'tax_calculation_merchant_mismatch' using errcode='23514';end if;
 for line in select * from jsonb_array_elements(p_receipt->'lines')loop
  select l into source_line from jsonb_array_elements(j.source->'lines')l where l->>'reference'=line->>'reference';
  if source_line is null or not(line ?& array['reference','amount_cents','tax_cents','tax_code','reasons'])or line-array['reference','amount_cents','tax_cents','tax_code','reasons']<>'{}'::jsonb
  or jsonb_typeof(line->'reasons')is distinct from 'array'or jsonb_array_length(line->'reasons')not between 1 and 30
  or exists(select 1 from jsonb_array_elements(line->'reasons')r where jsonb_typeof(r)<>'string'or length(r#>>'{}')not between 1 and 100 or r#>>'{}'='not_supported')
  or (line->>'reference')=any(seen)or line->'amount_cents'is distinct from source_line->'amount_cents'or line->'tax_code'is distinct from source_line->'tax_code'
  or jsonb_typeof(line->'tax_cents')is distinct from 'number' or line->>'tax_cents'!~'^(0|[1-9][0-9]{0,9})$'then raise exception 'tax_calculation_line_mismatch' using errcode='23514';end if;
  seen:=array_append(seen,line->>'reference');subtotal:=subtotal+(line->>'amount_cents')::bigint;tax:=tax+(line->>'tax_cents')::bigint;
 end loop;
 if p_receipt->>'shipping_cents' is distinct from j.source->>'shipping_cents' or (p_receipt->>'subtotal_cents')::bigint is distinct from subtotal
 or jsonb_typeof(p_receipt->'shipping_tax_cents')is distinct from 'number'or p_receipt->>'shipping_tax_cents'!~'^(0|[1-9][0-9]{0,9})$'
 or (p_receipt->>'tax_cents')::bigint is distinct from tax+(p_receipt->>'shipping_tax_cents')::bigint
 or (p_receipt->>'total_cents')::bigint is distinct from subtotal+(j.source->>'shipping_cents')::bigint+(p_receipt->>'tax_cents')::bigint
 or (p_receipt->>'total_cents')::numeric not between 0 and 2000000000 then raise exception 'tax_calculation_totals_mismatch' using errcode='23514';end if;
 insert into app_private.fulfillment_tax_results(job_id,receipt,attestation)values(j.id,p_receipt,'stripe_tax_server');return true;
end$$;
revoke all on function public.prepare_fulfillment_tax_review(text,uuid,jsonb,uuid),public.read_fulfillment_tax_review(text,uuid,uuid),public.read_tax_calculation_job_service(uuid),public.seal_stripe_tax_calculation(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.prepare_fulfillment_tax_review(text,uuid,jsonb,uuid),public.read_fulfillment_tax_review(text,uuid,uuid) to authenticated;
grant execute on function public.read_tax_calculation_job_service(uuid),public.seal_stripe_tax_calculation(uuid,jsonb) to service_role;
commit;
