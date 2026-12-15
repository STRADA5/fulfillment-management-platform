-- Explicit choice among this client's connected online payment providers.
-- Existing quote consumption remains the sole stock reservation; changing a default is unnecessary.
begin;
create or replace function public.begin_pos_online_sale(p_quote uuid,p_expected_version integer,p_provider uuid,p_customer_email text,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();quote public.pos_quotes;provider public.payment_providers;sale public.pos_sales;transaction public.payment_transactions;attempt public.pos_payment_attempts;payload jsonb;replay jsonb;result jsonb;begin
 select * into quote from public.pos_quotes where id=p_quote;
 if quote.id is null or quote.actor_user_id<>actor or not app_private.can_operate_pos_register(actor,quote.register_id) then raise exception 'pos_checkout_denied' using errcode='42501';end if;
 -- Share the existing tenant/provider lock order with connection, default changes and revocation.
 perform app_private.lock_payment_oauth_v2(quote.client_tenant_id);
 select * into provider from public.payment_providers where id=p_provider and tenant_id=quote.client_tenant_id and status='active' and onboarding_status='connected' and health_status='healthy' and deleted_at is null and provider_type in('square','stripe_connect','stripe_direct');
 if provider.id is null then raise exception 'pos_online_provider_required' using errcode='23514';end if;
 if lower(btrim(coalesce(p_customer_email,'')))!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'pos_customer_email_required' using errcode='22023';end if;
 payload:=jsonb_build_object('quote',p_quote,'version',p_expected_version,'provider',p_provider,'customer_email',lower(btrim(p_customer_email)));replay:=app_private.begin_fulfillment_access_request(actor,p_request,'begin_pos_online_sale',payload);if replay is not null then return replay;end if;
 sale:=app_private.consume_pos_quote(actor,p_quote,p_expected_version,'online',p_customer_email);insert into public.payment_transactions(tenant_id,order_id,provider_id,provider_type,status,amount_cents,currency,raw_response)
 values(sale.client_tenant_id,sale.order_id,provider.id,provider.provider_type,'pending',quote.total_cents,'USD',jsonb_build_object('pos_sale_id',sale.id)) returning * into transaction;
 insert into public.pos_payment_attempts(sale_id,client_tenant_id,payment_provider_id,provider_type,payment_transaction_id,amount_cents,expires_at,request_id)
 values(sale.id,sale.client_tenant_id,provider.id,provider.provider_type,transaction.id,quote.total_cents,now()+interval '30 minutes',p_request) returning * into attempt;
 result:=jsonb_build_object('sale_id',sale.id,'order_id',sale.order_id,'payment_attempt_id',attempt.id,'payment_transaction_id',transaction.id,'provider_id',provider.id,'provider_type',provider.provider_type,'amount_cents',attempt.amount_cents,'expires_at',attempt.expires_at);
 return app_private.finish_fulfillment_access_request(actor,p_request,'begin_pos_online_sale',payload,result);end$$;

commit;
