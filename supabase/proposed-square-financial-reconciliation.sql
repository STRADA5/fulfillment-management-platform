-- Provider-specific Square reversals. No Stripe identities or events are fabricated.
begin;
create table app_private.square_financial_events (
 id uuid primary key default gen_random_uuid(),provider_id uuid not null references public.payment_providers(id),
 tenant_id uuid not null,order_id uuid not null,transaction_id uuid not null,
 event_id text not null,payload_sha256 text not null check(payload_sha256~'^[a-f0-9]{64}$'),
 evidence jsonb not null,created_at timestamptz not null default clock_timestamp(),
 unique(provider_id,event_id),foreign key(transaction_id,tenant_id,order_id) references public.payment_transactions(id,tenant_id,order_id)
);
alter table app_private.square_financial_events enable row level security;
revoke all on app_private.square_financial_events from public,anon,authenticated,service_role;
create trigger immutable_square_financial_event before update or delete on app_private.square_financial_events for each row execute function app_private.reject_fulfillment_immutable_change();
alter table public.order_payment_review_holds drop constraint order_payment_review_holds_hold_reason_check;
alter table public.order_payment_review_holds add constraint order_payment_review_holds_hold_reason_check check(hold_reason in('payment_reversal','late_provider_payment','stripe_partial_refund','stripe_full_refund','stripe_dispute','square_financial_review'));
alter table public.order_payment_review_holds drop constraint order_payment_review_holds_source_shape_check;
alter table public.order_payment_review_holds add constraint order_payment_review_holds_source_shape_check check(
 (hold_reason='payment_reversal' and source_payment_record_id is not null and source_payment_transaction_id is null and source_webhook_event_id is null)
 or(hold_reason='late_provider_payment' and source_payment_record_id is null and source_payment_transaction_id is not null and source_webhook_event_id is not null)
 or(hold_reason in('stripe_partial_refund','stripe_full_refund','stripe_dispute','square_financial_review') and source_payment_record_id is null and source_payment_transaction_id is not null and source_webhook_event_id is null));
create unique index square_financial_open_hold on public.order_payment_review_holds(tenant_id,source_payment_transaction_id) where status='open' and hold_reason='square_financial_review';

create function public.process_square_financial_event(p_evidence jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare tx public.payment_transactions;ord public.orders;prior app_private.square_financial_events;next_refund integer;owns_hold boolean;
 tenant uuid;provider uuid;transaction_id uuid;target_order uuid;amount integer;refunded integer;begin
 if auth.role() is distinct from 'service_role' then raise exception 'square_financial_service_required' using errcode='42501';end if;
 if p_evidence is null or jsonb_typeof(p_evidence)<>'object' or not(p_evidence ?& array['tenant_id','provider_id','provider_account_id','order_id','transaction_id','external_order_id','payment_id','location_id','amount_cents','currency','event_id','event_type','event_created_at','verified_payload_sha256','kind','object_id','object_state','object_amount_cents','cumulative_refunded_cents'])
  or (select count(*) from jsonb_object_keys(p_evidence))<>19 or exists(select 1 from jsonb_each(p_evidence) e where e.value='null'::jsonb) then raise exception 'square_financial_evidence_required' using errcode='22023';end if;
 tenant:=(p_evidence->>'tenant_id')::uuid;provider:=(p_evidence->>'provider_id')::uuid;transaction_id:=(p_evidence->>'transaction_id')::uuid;target_order:=(p_evidence->>'order_id')::uuid;
 amount:=(p_evidence->>'amount_cents')::integer;refunded:=(p_evidence->>'cumulative_refunded_cents')::integer;
 if tenant is null or provider is null or transaction_id is null or target_order is null or amount is null or amount<=0 or refunded is null or refunded<0 or refunded>amount
  or p_evidence->>'currency' is distinct from 'USD' or p_evidence->>'verified_payload_sha256' !~ '^[a-f0-9]{64}$'
  or exists(select 1 from unnest(array['provider_account_id','external_order_id','payment_id','location_id','event_id','object_id']) k where p_evidence->>k is null or p_evidence->>k !~ '^[A-Za-z0-9_-]{1,255}$')
  or (p_evidence->>'object_amount_cents')::integer not between 1 and amount or (p_evidence->>'event_created_at')::timestamptz is null
  or not((p_evidence->>'kind'='refund' and p_evidence->>'event_type' in('refund.created','refund.updated') and p_evidence->>'object_state' in('PENDING','COMPLETED','REJECTED','FAILED'))
    or(p_evidence->>'kind'='dispute' and p_evidence->>'event_type' in('dispute.created','dispute.state.updated') and p_evidence->>'object_state' in('INQUIRY_EVIDENCE_REQUIRED','INQUIRY_PROCESSING','INQUIRY_CLOSED','EVIDENCE_REQUIRED','PROCESSING','WON','LOST','ACCEPTED')))
 then raise exception 'square_financial_evidence_invalid' using errcode='22023';end if;
 select * into ord from public.orders where id=target_order and tenant_id=tenant for update;
 select * into tx from public.payment_transactions where id=transaction_id for update;
 if ord.id is null or tx.id is null or tx.tenant_id<>tenant or tx.order_id<>target_order or tx.provider_id<>provider or tx.provider_type<>'square' or tx.external_id is distinct from p_evidence->>'external_order_id' or tx.amount_cents<>amount or upper(tx.currency)<>'USD'
  or not exists(select 1 from public.payment_providers p where p.id=provider and p.tenant_id=tenant and p.provider_type='square' and p.external_account_id=p_evidence->>'provider_account_id') then raise exception 'square_financial_payment_mismatch' using errcode='23514';end if;
 select * into prior from app_private.square_financial_events e where e.provider_id=provider and e.event_id=p_evidence->>'event_id';
 if prior.id is not null then
  if prior.transaction_id<>tx.id or prior.payload_sha256<>p_evidence->>'verified_payload_sha256' then raise exception 'square_financial_event_conflict' using errcode='23514';end if;
  return jsonb_build_object('reason','already-processed');
 end if;
 if exists(select 1 from app_private.square_financial_events e where e.transaction_id=tx.id and e.evidence->>'payment_id'<>p_evidence->>'payment_id') then raise exception 'square_financial_payment_changed' using errcode='23514';end if;
 insert into app_private.square_financial_events(provider_id,tenant_id,order_id,transaction_id,event_id,payload_sha256,evidence)
 values(provider,tenant,target_order,transaction_id,p_evidence->>'event_id',p_evidence->>'verified_payload_sha256',p_evidence);
 next_refund:=greatest(tx.refunded_amount_cents,refunded);
 update public.payment_transactions set refunded_amount_cents=next_refund,status=case when next_refund=amount then 'refunded' else status end,updated_at=now() where id=tx.id;
 owns_hold:=not ord.compliance_hold or exists(select 1 from public.order_payment_review_holds h where h.tenant_id=tenant and h.order_id=ord.id and h.status='open' and h.owns_order_hold);
 insert into public.order_payment_review_holds(tenant_id,order_id,hold_reason,source_payment_transaction_id,owns_order_hold,opened_by_label)
 values(tenant,ord.id,'square_financial_review',tx.id,owns_hold,'Square financial reconciliation') on conflict do nothing;
 update public.orders set compliance_hold=true,payment_status=case when next_refund=amount then 'refunded' else payment_status end,updated_at=now() where id=ord.id;
 return jsonb_build_object('reason','recorded-review-required');
end$$;
revoke all on function public.process_square_financial_event(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.process_square_financial_event(jsonb) to service_role;
commit;
