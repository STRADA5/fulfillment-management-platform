-- Separate durable work: external Tax API availability cannot roll back a
-- verified payment. Historical/manual orders are never enrolled retroactively.
begin;
create table app_private.fulfillment_tax_reports(
 job_id uuid primary key references app_private.fulfillment_tax_jobs(id),order_id uuid not null unique references public.orders(id),
 payment_transaction_id uuid references public.payment_transactions(id),original_transaction text,
 refunded_cents integer not null default 0 check(refunded_cents>=0),
 lease_token uuid,lease_until timestamptz,attempt_started_at timestamptz,
 pending_refund_cents integer,pending_reference text,
 needs_review boolean not null default false,created_at timestamptz not null default clock_timestamp()
);
create table app_private.fulfillment_tax_report_receipts(
 job_id uuid not null references app_private.fulfillment_tax_jobs(id),reference text not null unique,
 transaction_id text not null unique,receipt jsonb not null,created_at timestamptz not null default clock_timestamp(),primary key(job_id,reference)
);
alter table app_private.fulfillment_tax_reports enable row level security;
alter table app_private.fulfillment_tax_report_receipts enable row level security;
revoke all on app_private.fulfillment_tax_reports,app_private.fulfillment_tax_report_receipts from public,anon,authenticated,service_role;
create trigger immutable_tax_report_receipt before update or delete on app_private.fulfillment_tax_report_receipts for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.tax_order_for_job(p_job uuid)returns uuid
language sql stable set search_path='' as $$select coalesce(t.order_id,(select s.order_id from public.pos_sales s where s.quote_id=t.quote_id and s.client_tenant_id=t.tenant_id))from app_private.fulfillment_checkout_tax t where t.job_id=p_job$$;
revoke all on function app_private.tax_order_for_job(uuid)from public,anon,authenticated,service_role;

create function app_private.verified_cash_tax_payment(p_tenant uuid,p_order uuid,p_total integer)returns uuid
language sql stable set search_path='' as $$
 select tx.id from public.payment_transactions tx join public.pos_sales s on s.order_id=tx.order_id and s.client_tenant_id=tx.tenant_id
 where tx.tenant_id=p_tenant and tx.order_id=p_order and tx.provider_type='cash'and tx.provider_id is null and tx.status in('paid','refunded')
 and tx.amount_cents=p_total and tx.currency='USD'and tx.raw_response->>'pos_sale_id'=s.id::text and s.payment_method='cash'and s.session_id is not null
 and exists(select 1 from public.pos_cash_events e where e.session_id=s.session_id and e.actor_user_id=s.actor_user_id and e.evidence->>'sale_id'=s.id::text and e.event_type in('sale','change')
  group by e.request_id having count(*)=2 and sum(e.amount_cents)=p_total)
 order by tx.created_at,tx.id limit 1
$$;
revoke all on function app_private.verified_cash_tax_payment(uuid,uuid,integer)from public,anon,authenticated,service_role;

create function app_private.verified_tax_refunded_total(p_tenant uuid,p_order uuid,p_transaction uuid)returns integer
language plpgsql stable set search_path='' as $$declare refunded integer;square_refund integer:=0;begin
 select coalesce(max(e.refunded_amount_cents),0)into refunded from public.stripe_financial_events e where e.tenant_id=p_tenant and e.order_id=p_order and e.payment_transaction_id=p_transaction;
 if to_regclass('app_private.square_financial_events')is not null then
  execute 'select coalesce(max((e.evidence->>''cumulative_refunded_cents'')::integer),0)from app_private.square_financial_events e where e.tenant_id=$1 and e.order_id=$2 and e.transaction_id=$3 and e.evidence->>''kind''=''refund''and e.evidence->>''object_state''=''COMPLETED'''into square_refund using p_tenant,p_order,p_transaction;
 end if;
 return greatest(refunded,square_refund);
end$$;
revoke all on function app_private.verified_tax_refunded_total(uuid,uuid,uuid)from public,anon,authenticated,service_role;

create function public.list_pending_tax_reports_service()returns jsonb
language plpgsql security definer set search_path='' as $$begin
 if auth.role()is distinct from 'service_role'then raise exception 'tax_service_required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(id)from(
  select j.id from app_private.fulfillment_tax_jobs j join app_private.fulfillment_checkout_tax t on t.job_id=j.id
  left join app_private.fulfillment_tax_reports r on r.job_id=j.id
  where j.source->'profile'->>'engine'='stripe_tax' and not coalesce(r.needs_review,false)
  and (r.lease_until is null or r.lease_until<=now())
  and (r.original_transaction is null or r.pending_reference is not null or app_private.verified_tax_refunded_total(j.tenant_id,r.order_id,r.payment_transaction_id)>r.refunded_cents)
  and (exists(select 1 from public.payment_transaction_reconciliation_proofs p where p.order_id=app_private.tax_order_for_job(j.id)and p.tenant_id=j.tenant_id)
   or(j.source->'profile'->>'stripe_environment'='live'and app_private.verified_cash_tax_payment(j.tenant_id,app_private.tax_order_for_job(j.id),(select (receipt->>'total_cents')::integer from app_private.fulfillment_tax_results where job_id=j.id))is not null))
  order by coalesce(r.attempt_started_at,j.created_at),j.id limit 25
 )x),'[]'::jsonb);
end$$;

create function public.claim_tax_report_service(p_job uuid)returns jsonb
language plpgsql security definer set search_path='' as $$
declare j app_private.fulfillment_tax_jobs;r app_private.fulfillment_tax_reports;calculation jsonb;proof public.payment_transaction_reconciliation_proofs;
 payment public.payment_transactions;order_key uuid;refund integer:=0;square_refund integer:=0;token uuid:=gen_random_uuid();reference text;begin
 if auth.role()is distinct from 'service_role'then raise exception 'tax_service_required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('tax-report:'||p_job::text,0));
 select * into j from app_private.fulfillment_tax_jobs where id=p_job;
 select receipt into calculation from app_private.fulfillment_tax_results where job_id=p_job;
 order_key:=app_private.tax_order_for_job(p_job);
 if j.id is null or j.source->'profile'->>'engine'<>'stripe_tax'or calculation is null or order_key is null then raise exception 'tax_reporting_order_required' using errcode='23514';end if;
 select p.* into proof from public.payment_transaction_reconciliation_proofs p
 join public.payment_transactions tx on tx.id=p.payment_transaction_id and tx.tenant_id=p.tenant_id and tx.order_id=p.order_id and tx.provider_id=p.payment_provider_id
 join public.payment_providers provider on provider.id=p.payment_provider_id and provider.tenant_id=p.tenant_id
 where p.order_id=order_key and p.tenant_id=j.tenant_id and p.amount_cents=(calculation->>'total_cents')::bigint and p.currency='USD'
 and p.transaction_status='paid'and tx.amount_cents=p.amount_cents and tx.currency='USD'and provider.environment=calculation->>'environment'
 order by p.reconciled_at,p.id limit 1;
 if proof.id is not null then select * into payment from public.payment_transactions where id=proof.payment_transaction_id;
 elsif calculation->>'environment'='live'then select * into payment from public.payment_transactions where id=app_private.verified_cash_tax_payment(j.tenant_id,order_key,(calculation->>'total_cents')::integer);end if;
 if payment.id is null then return jsonb_build_object('status','awaiting_verified_payment');end if;
 if exists(select 1 from public.payment_transaction_reconciliation_proofs p where p.order_id=order_key and p.tenant_id=j.tenant_id and p.payment_transaction_id<>payment.id)then raise exception 'tax_reporting_multiple_payments_review' using errcode='23514';end if;
 insert into app_private.fulfillment_tax_reports(job_id,order_id,payment_transaction_id)values(p_job,order_key,payment.id)on conflict(job_id)do nothing;
 select * into r from app_private.fulfillment_tax_reports where job_id=p_job for update;
 if r.order_id<>order_key or r.payment_transaction_id<>payment.id then raise exception 'tax_reporting_original_payment_required' using errcode='23514';end if;
 if r.needs_review then return jsonb_build_object('status','review_required');end if;
 if r.lease_until>now()then return jsonb_build_object('status','busy');end if;
 -- Stripe only promises idempotency retention for at least 24 hours. Keep the
 -- original reference; do not create a new operation after an ambiguous day.
 if r.attempt_started_at<now()-interval '23 hours'then
  update app_private.fulfillment_tax_reports set needs_review=true,lease_token=null,lease_until=null where job_id=p_job;
  return jsonb_build_object('status','review_required');
 end if;
 refund:=greatest(app_private.verified_tax_refunded_total(j.tenant_id,order_key,payment.id),r.refunded_cents);
 if refund>(calculation->>'total_cents')::integer then raise exception 'tax_reporting_refund_review' using errcode='23514';end if;
 if r.original_transaction is not null and refund=r.refunded_cents and r.pending_reference is null then return jsonb_build_object('status','current');end if;
 if r.pending_reference is null then
  reference:='solseal-tax-'||j.id::text||case when r.original_transaction is null then '-sale'else '-refund-'||refund::text end;
  update app_private.fulfillment_tax_reports set pending_reference=reference,pending_refund_cents=case when original_transaction is null then 0 else refund end,attempt_started_at=clock_timestamp()where job_id=p_job;
 end if;
 update app_private.fulfillment_tax_reports set lease_token=token,lease_until=clock_timestamp()+interval '5 minutes'where job_id=p_job returning * into r;
 return jsonb_build_object('status','claimed','job_id',j.id,'tenant_id',j.tenant_id,'order_id',order_key,'lease_token',token,'reference',r.pending_reference,
  'kind',case when r.original_transaction is null then 'sale'else 'refund'end,'original_transaction',r.original_transaction,
  'refund_cents',r.pending_refund_cents-r.refunded_cents,'cumulative_refunded_cents',r.pending_refund_cents,'calculation',calculation,'source',j.source);
end$$;

create function public.complete_tax_report_service(p_job uuid,p_lease uuid,p_receipt jsonb)returns boolean
language plpgsql security definer set search_path='' as $$declare r app_private.fulfillment_tax_reports;calculation jsonb;prior jsonb;amount bigint;begin
 if auth.role()is distinct from 'service_role'then raise exception 'tax_service_required' using errcode='42501';end if;
 select receipt into prior from app_private.fulfillment_tax_report_receipts where job_id=p_job and reference=p_receipt->>'reference';
 if prior is not null then if prior<>p_receipt then raise exception 'tax_reporting_receipt_conflict' using errcode='23505';end if;return true;end if;
 select * into r from app_private.fulfillment_tax_reports where job_id=p_job for update;
 select receipt into calculation from app_private.fulfillment_tax_results where job_id=p_job;
 if r.job_id is null or r.lease_token is distinct from p_lease or r.lease_until<=now()or r.needs_review then raise exception 'tax_reporting_lease_required' using errcode='40001';end if;
 amount:=case when r.original_transaction is null then (calculation->>'total_cents')::bigint else -(r.pending_refund_cents-r.refunded_cents)::bigint end;
 if p_receipt is null or jsonb_typeof(p_receipt)<>'object'or not(p_receipt ?& array['transaction_id','reference','environment','merchant_account_id','currency','kind','original_transaction','total_cents'])
 or p_receipt-array['transaction_id','reference','environment','merchant_account_id','currency','kind','original_transaction','total_cents']<>'{}'::jsonb
 or p_receipt->>'transaction_id'!~'^tax_[A-Za-z0-9]+$'or p_receipt->>'reference'is distinct from r.pending_reference
 or p_receipt->>'environment'is distinct from calculation->>'environment'or p_receipt->>'merchant_account_id'is distinct from calculation->>'merchant_account_id'
 or p_receipt->>'currency'is distinct from 'USD'or p_receipt->>'kind'is distinct from (case when r.original_transaction is null then 'sale'else 'refund'end)
 or p_receipt->>'original_transaction'is distinct from r.original_transaction or (p_receipt->>'total_cents')::bigint is distinct from amount
 then raise exception 'tax_reporting_receipt_invalid' using errcode='23514';end if;
 insert into app_private.fulfillment_tax_report_receipts(job_id,reference,transaction_id,receipt)values(p_job,r.pending_reference,p_receipt->>'transaction_id',p_receipt);
 update app_private.fulfillment_tax_reports set original_transaction=coalesce(original_transaction,p_receipt->>'transaction_id'),refunded_cents=pending_refund_cents,
  lease_token=null,lease_until=null,attempt_started_at=null,pending_refund_cents=null,pending_reference=null where job_id=p_job;
 return true;
end$$;
revoke all on function public.list_pending_tax_reports_service(),public.claim_tax_report_service(uuid),public.complete_tax_report_service(uuid,uuid,jsonb)from public,anon,authenticated,service_role;
grant execute on function public.list_pending_tax_reports_service(),public.claim_tax_report_service(uuid),public.complete_tax_report_service(uuid,uuid,jsonb)to service_role;

create function public.read_fulfillment_tax_reporting(p_tenant uuid)returns jsonb
language plpgsql security definer set search_path='' as $$declare actor uuid:=app_private.require_fulfillment_tax_manager(p_tenant);items jsonb;begin
 select coalesce(jsonb_agg(item order by created_at desc,job_id),'[]'::jsonb)into items from(
  select j.id job_id,j.created_at,jsonb_build_object('job_id',j.id,'order_number',o.order_number,'tax_cents',(calculation.receipt->>'tax_cents')::integer,
   'state',case when r.needs_review then 'review_required'when r.pending_reference is not null then 'pending'when r.original_transaction is not null and app_private.verified_tax_refunded_total(p_tenant,o.id,r.payment_transaction_id)>r.refunded_cents then 'refund_pending'
    when r.original_transaction is not null then 'current'
    when exists(select 1 from public.payment_transaction_reconciliation_proofs p where p.tenant_id=p_tenant and p.order_id=o.id)
     or app_private.verified_cash_tax_payment(p_tenant,o.id,o.total_cents)is not null then 'pending'else 'awaiting_payment'end) item
  from app_private.fulfillment_tax_jobs j join app_private.fulfillment_checkout_tax t on t.job_id=j.id
  join app_private.fulfillment_tax_results calculation on calculation.job_id=j.id join public.orders o on o.id=app_private.tax_order_for_job(j.id)and o.tenant_id=p_tenant
  left join app_private.fulfillment_tax_reports r on r.job_id=j.id
  where j.tenant_id=p_tenant and j.source->'profile'->>'engine'='stripe_tax'order by j.created_at desc,j.id limit 50
 )x;
 return jsonb_build_object('tenant_id',p_tenant,'actor_id',actor,'items',items);
end$$;
revoke all on function public.read_fulfillment_tax_reporting(uuid)from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_tax_reporting(uuid)to authenticated;
commit;
