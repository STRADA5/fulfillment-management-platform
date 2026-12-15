-- Synthetic Suite source regression; installation admin fixture adapted.
begin;

set local search_path=public;
select no_plan();

insert into auth.users(id,email,email_confirmed_at) values
 ('fd100000-0000-4000-8000-000000000001','manager-pos@example.test',now()),
 ('fd100000-0000-4000-8000-000000000002','operator-pos@example.test',now()),
 ('fd100000-0000-4000-8000-000000000003','outsider-pos@example.test',now());
insert into public.profiles(id,email) select id,email from auth.users where id::text like 'fd100000-%';
insert into public.tenants(id,name,slug,support_email,plan_key,subscription_status,sales_tax_enabled,sales_tax_rate_millionths)
values('fd200000-0000-4000-8000-000000000001','POS Client','strada-vitality','manager-pos@example.test','launch','trialing',true,100000);
-- Explicit synthetic pricing approval; no production/bootstrap seed.
insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) select id,case when slug='strada-vitality' then 'organization_tier' else 'standard' end,(select id from auth.users order by id limit 1),'synthetic-test-only' from public.tenants on conflict do nothing;

insert into public.products(id,tenant_id,name,slug,classification,status,public_visible)
values
 ('fd300000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000001','POS item','pos-item','supplement','active',false),
 ('fd300000-0000-4000-8000-000000000002','fd200000-0000-4000-8000-000000000001','Out of stock item','out-of-stock-item','supplement','active',false),
 ('fd300000-0000-4000-8000-000000000003','fd200000-0000-4000-8000-000000000001','Unpriced POS draft','unpriced-pos-draft','supplement','active',false);
insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents,status)
values
 ('fd400000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000001','fd300000-0000-4000-8000-000000000001','POS-SKU','Default',1000,'active'),
 ('fd400000-0000-4000-8000-000000000002','fd200000-0000-4000-8000-000000000001','fd300000-0000-4000-8000-000000000002','NO-STOCK','Default',1500,'active'),
 ('fd400000-0000-4000-8000-000000000003','fd200000-0000-4000-8000-000000000001','fd300000-0000-4000-8000-000000000003','NO-PRICE','Default',2000,'active');
insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available)
values('fd500000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000001','fd300000-0000-4000-8000-000000000001','fd400000-0000-4000-8000-000000000001','POS-LOT','available',30,30);
insert into public.customers(id,tenant_id,email,first_name,status) values
 ('fda00000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000001','tier-two@example.test','Tier Two','active'),
 ('fda00000-0000-4000-8000-000000000002','fd200000-0000-4000-8000-000000000001','tier-three@example.test','Tier Three','active');
insert into public.customer_addresses(id,tenant_id,customer_id,name,line1,city,region,postal_code,country) values
 ('fdb00000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000001','fda00000-0000-4000-8000-000000000001','Tier Two','10 Tier St','Reno','NV','89501','US'),
 ('fdb00000-0000-4000-8000-000000000002','fd200000-0000-4000-8000-000000000001','fda00000-0000-4000-8000-000000000002','Tier Three','20 Tier St','Reno','NV','89501','US');
insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled) values
 ('fd200000-0000-4000-8000-000000000001','strada-vitality-test','Strada Vitality Test',true);
insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,pricing_tier) values
 ('fdc00000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000001','fda00000-0000-4000-8000-000000000001','fdb00000-0000-4000-8000-000000000001','Tier Two Organization',true,'tier_2'),
 ('fdc00000-0000-4000-8000-000000000002','fd200000-0000-4000-8000-000000000001','fda00000-0000-4000-8000-000000000002','fdb00000-0000-4000-8000-000000000002','Tier Three Organization',true,'tier_3');
insert into public.pos_organization_tier_prices(
  tenant_id,sku,source_code,tier_2_individual_cents,tier_2_kit_cents,
  tier_3_individual_cents,tier_3_kit_cents
) values
 ('fd200000-0000-4000-8000-000000000001','POS-SKU','TEST',100,700,150,1000),
 ('fd200000-0000-4000-8000-000000000001','NO-STOCK','TEST',200,1500,250,2000);
insert into public.fulfillment_client_entitlements(client_tenant_id,status,activated_by)
values('fd200000-0000-4000-8000-000000000001','active','fd100000-0000-4000-8000-000000000001');
insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,status,created_by) values
 ('fd600000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000001','fd100000-0000-4000-8000-000000000001','client_manager','active','fd100000-0000-4000-8000-000000000001'),
 ('fd600000-0000-4000-8000-000000000002','fd200000-0000-4000-8000-000000000001','fd100000-0000-4000-8000-000000000002','pos_employee','active','fd100000-0000-4000-8000-000000000001');
insert into public.payment_providers(id,tenant_id,provider_type,status,display_name,config_public,is_default,onboarding_status,health_status,environment,external_account_id)
values('fd700000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000001','stripe_connect','active','Client Stripe','{}',true,'connected','healthy','live','acct_pos_test');

select ok(not has_table_privilege('authenticated','public.pos_sales','SELECT,INSERT,UPDATE,DELETE'),'POS sale records are private');
select ok(not has_function_privilege('authenticated','public.attach_pos_payment_link(uuid,text,text,text)','EXECUTE'),'browser cannot attach a checkout link');
select ok(not has_function_privilege('authenticated','public.reconcile_pos_payment_attempt(uuid,text,timestamp with time zone,text,jsonb)','EXECUTE'),'browser cannot claim provider payment evidence');
create temporary table pos_refs(key text primary key,id uuid not null);
grant select,insert,update,delete on pos_refs to authenticated,service_role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into pos_refs values('location',(public.create_fulfillment_location('client',null,'fd200000-0000-4000-8000-000000000001','store','POS-1','POS Store','America/Chicago','{"name":"POS Store","line1":"10 Main St","city":"Reno","region":"NV","postal_code":"89501","country_code":"US"}','fd800000-0000-4000-8000-000000000001')->>'location_id')::uuid);
select lives_ok(format($$select public.initialize_fulfillment_batch_stock('fd200000-0000-4000-8000-000000000001',null,%L::uuid,'fd500000-0000-4000-8000-000000000001','fd800000-0000-4000-8000-000000000002')$$,(select id from pos_refs where key='location')),'manager initializes POS stock');
select lives_ok($$select public.configure_pos_tax_coverage('fd200000-0000-4000-8000-000000000001','NV','active',null,'fd800000-0000-4000-8000-000000000003')$$,'manager approves exact US tax region');
insert into pos_refs values('register',(public.create_pos_register('fd200000-0000-4000-8000-000000000001',(select id from pos_refs where key='location'),'REG-1','Front register',true,'fd800000-0000-4000-8000-000000000004')->>'register_id')::uuid);
select lives_ok(format($$select public.assign_pos_register(%L::uuid,'fd600000-0000-4000-8000-000000000001','manager','active',null,'fd800000-0000-4000-8000-000000000005')$$,(select id from pos_refs where key='register')),'manager receives register assignment');
select lives_ok(format($$select public.assign_pos_register(%L::uuid,'fd600000-0000-4000-8000-000000000002','operator','active',null,'fd800000-0000-4000-8000-000000000006')$$,(select id from pos_refs where key='register')),'POS employee receives register assignment');
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
insert into pos_refs values('session',(public.open_pos_register_session((select id from pos_refs where key='register'),1000,'fd800000-0000-4000-8000-000000000007')->>'session_id')::uuid);
select throws_ok(format($$select public.pos_quote_v3('fd200000-0000-4000-8000-000000000001',%L::uuid,%L::uuid,'local_handover','US','NV',
 '[{"variant_id":"fd400000-0000-4000-8000-000000000001","batch_id":"fd500000-0000-4000-8000-000000000001","quantity":1}]',0,'{"name":"Buyer"}',null,'fd800000-0000-4000-8000-000000000017')$$,(select id from pos_refs where key='register'),(select id from pos_refs where key='location')),'23514','pos_organization_tier_required','Strada Vitality requires an organization-assigned price tier');
insert into pos_refs values('tier-2-quote',(public.pos_quote_v3('fd200000-0000-4000-8000-000000000001',(select id from pos_refs where key='register'),(select id from pos_refs where key='location'),'local_handover','US','NV',
 '[{"variant_id":"fd400000-0000-4000-8000-000000000001","batch_id":"fd500000-0000-4000-8000-000000000001","quantity":11}]',0,'{"name":"Tier Two Buyer"}','fdc00000-0000-4000-8000-000000000001','fd800000-0000-4000-8000-000000000018')->>'quote_id')::uuid);
insert into pos_refs values('tier-3-quote',(public.pos_quote_v3('fd200000-0000-4000-8000-000000000001',(select id from pos_refs where key='register'),(select id from pos_refs where key='location'),'local_handover','US','NV',
 '[{"variant_id":"fd400000-0000-4000-8000-000000000001","batch_id":"fd500000-0000-4000-8000-000000000001","quantity":11}]',0,'{"name":"Tier Three Buyer"}','fdc00000-0000-4000-8000-000000000002','fd800000-0000-4000-8000-000000000019')->>'quote_id')::uuid);
reset role;
select is((select subtotal_cents from public.pos_quotes where id=(select id from pos_refs where key='tier-2-quote')),800,'Tier 2 uses one ten-vial kit plus one individual price');
select is((select subtotal_cents from public.pos_quotes where id=(select id from pos_refs where key='tier-3-quote')),1150,'Tier 3 uses its organization-assigned kit and individual prices');
select is((select organization_pricing_tier from public.pos_quotes where id=(select id from pos_refs where key='tier-3-quote')),'tier_3','quote snapshots the assigned organization tier');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select is(jsonb_array_length(public.read_pos_seller_workspace('fd200000-0000-4000-8000-000000000001')->'catalog'),2,'seller workspace counts only published tier-priced items, including out-of-stock products');
select is((select (item->>'available_quantity')::integer from jsonb_array_elements(public.read_pos_seller_workspace('fd200000-0000-4000-8000-000000000001')->'catalog') item where item->>'sku'='NO-STOCK'),0,'out-of-stock catalog items are visible without becoming oversellable');
select is((select count(*)::integer from jsonb_array_elements(public.read_pos_seller_workspace('fd200000-0000-4000-8000-000000000001')->'catalog') item where item->>'sku'='NO-PRICE'),0,'unpriced products remain excluded from seller POS publication and counts');
select throws_ok(format($$select public.pos_quote_v1('fd200000-0000-4000-8000-000000000001',%L::uuid,%L::uuid,'local_handover','US','CA',
 '[{"variant_id":"fd400000-0000-4000-8000-000000000001","batch_id":"fd500000-0000-4000-8000-000000000001","quantity":1}]',0,'fd800000-0000-4000-8000-000000000008')$$,(select id from pos_refs where key='register'),(select id from pos_refs where key='location')),'23514','pos_tax_coverage_required','unsupported tax region blocks checkout');
select throws_ok(format($$select public.pos_quote_v1('fd200000-0000-4000-8000-000000000001',%L::uuid,%L::uuid,'local_handover','US','NV',
 '[{"variant_id":"fd400000-0000-4000-8000-000000000001","batch_id":"fd500000-0000-4000-8000-000000000001","quantity":1}]',100,'fd800000-0000-4000-8000-000000000009')$$,(select id from pos_refs where key='register'),(select id from pos_refs where key='location')),'42501','pos_discount_manager_required','POS employee cannot apply arbitrary discount');
insert into pos_refs values('cash-quote',(public.pos_quote_v3('fd200000-0000-4000-8000-000000000001',(select id from pos_refs where key='register'),(select id from pos_refs where key='location'),'local_handover','US','NV',
 '[{"variant_id":"fd400000-0000-4000-8000-000000000001","batch_id":"fd500000-0000-4000-8000-000000000001","quantity":2}]',0,
 '{"name":"Walk-in Buyer","email":null,"phone":"555-0100","address":{}}','fdc00000-0000-4000-8000-000000000001','fd800000-0000-4000-8000-000000000010')->>'quote_id')::uuid);
insert into pos_refs values('cash-sale',(public.complete_pos_cash_sale((select id from pos_refs where key='cash-quote'),1,(select id from pos_refs where key='session'),500,'fd800000-0000-4000-8000-000000000011')->>'sale_id')::uuid);
select lives_ok(format($$select public.close_pos_register_session(%L::uuid,1,1220,'fd800000-0000-4000-8000-000000000012')$$,(select id from pos_refs where key='session')),'operator closes an exact cash drawer');
reset role;
select is((select total_cents from public.orders where id=(select order_id from public.pos_sales where id=(select id from pos_refs where key='cash-sale'))),220,'server quote applies the organization tier and exact 10 percent approved tax');
select is((select quantity_available from public.batches where id='fd500000-0000-4000-8000-000000000001'),28,'cash sale reserves two units once');
select is((select sum(amount_cents)::integer from public.pos_cash_events where session_id=(select id from pos_refs where key='session') and event_type in('opening','sale','change')),1220,'cash received and change reconcile to drawer total');
select is((select shipping_address->>'name' from public.orders where id=(select order_id from public.pos_sales where id=(select id from pos_refs where key='cash-sale'))),'Walk-in Buyer','seller customer snapshot reaches the canonical order');

reset role;
select is((select count(*)::integer from public.orders orders join public.pos_sales sale on sale.order_id=orders.id where orders.tenant_id='fd200000-0000-4000-8000-000000000001'),1,'Strada Suite receives the seller-created POS order');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into pos_refs values('online-quote',(public.pos_quote_v3('fd200000-0000-4000-8000-000000000001',(select id from pos_refs where key='register'),(select id from pos_refs where key='location'),'shipment','US','NV',
 '[{"variant_id":"fd400000-0000-4000-8000-000000000001","batch_id":"fd500000-0000-4000-8000-000000000001","quantity":1}]',100,
 '{"name":"Online Buyer","email":"buyer@example.test","address":{"line1":"10 Main St","city":"Reno","region":"NV","postal_code":"89501","country":"US"}}',
 'fdc00000-0000-4000-8000-000000000002','fd800000-0000-4000-8000-000000000013')->>'quote_id')::uuid);
insert into pos_refs values('attempt',(public.begin_pos_online_sale((select id from pos_refs where key='online-quote'),1,'fd700000-0000-4000-8000-000000000001','buyer@example.test','fd800000-0000-4000-8000-000000000014')->>'payment_attempt_id')::uuid);
reset role;
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select lives_ok(format($$select public.attach_pos_payment_link(%L::uuid,'pi_pos_1','https://checkout.stripe.test/pos','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')$$,(select id from pos_refs where key='attempt')),'trusted server attaches client-provider checkout');
select lives_ok(format($$select public.reconcile_pos_payment_attempt(%L::uuid,'evt_pos_1',now(),'paid','{"verified":true}')$$,(select id from pos_refs where key='attempt')),'verified provider evidence marks online sale paid');
select lives_ok(format($$select public.reconcile_pos_payment_attempt(%L::uuid,'evt_pos_1',now(),'paid','{"verified":true}')$$,(select id from pos_refs where key='attempt')),'duplicate provider event is idempotent');
reset role;
select is((select status from public.pos_sales where id=(select sale_id from public.pos_payment_attempts where id=(select id from pos_refs where key='attempt'))),'paid','online sale settles only after provider evidence');
select is((select payment_status from public.orders where id=(select order_id from public.pos_sales where id=(select sale_id from public.pos_payment_attempts where id=(select id from pos_refs where key='attempt')))),'paid','canonical order reflects verified payment');
insert into pos_refs select 'online-sale',sale_id from public.pos_payment_attempts where id=(select id from pos_refs where key='attempt');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok(format($$select public.request_pos_refund(%L::uuid,50,'customer return','fd800000-0000-4000-8000-000000000015')$$,(select id from pos_refs where key='online-sale')),'42501','pos_refund_manager_required','POS employee cannot initiate refund');
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select lives_ok(format($$select public.request_pos_refund(%L::uuid,50,'customer return','fd800000-0000-4000-8000-000000000016')$$,(select id from pos_refs where key='online-sale')),'manager can request bounded refund without claiming provider success');
reset role;
select is((select status from public.pos_refund_attempts limit 1),'requested','refund remains pending until separate provider evidence');
select throws_ok($$update public.pos_payment_events set evidence='{}'::jsonb$$,'42501','fulfillment_immutable_record','provider payment evidence is immutable');
select is((select count(*)::integer from public.tenant_members where tenant_id='fd200000-0000-4000-8000-000000000001'),0,'POS access creates no Suite seats');
-- Square uses its order ID as the external correlation, not an unrelated card attempt ID.
update public.payment_providers set is_default=false where id='fd700000-0000-4000-8000-000000000001';
insert into public.payment_providers(id,tenant_id,provider_type,status,display_name,config_public,is_default,onboarding_status,health_status,environment,external_account_id)
values('fd700000-0000-4000-8000-000000000002','fd200000-0000-4000-8000-000000000001','square','active','Synthetic Square','{}',true,'connected','healthy','test','square_merchant_synthetic');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into pos_refs values('square-quote',(public.pos_quote_v3('fd200000-0000-4000-8000-000000000001',(select id from pos_refs where key='register'),(select id from pos_refs where key='location'),'local_handover','US','NV',
 '[{"variant_id":"fd400000-0000-4000-8000-000000000001","batch_id":"fd500000-0000-4000-8000-000000000001","quantity":1}]',0,
 '{"name":"Square Buyer","email":"square@example.test","address":{}}','fdc00000-0000-4000-8000-000000000002','fd800000-0000-4000-8000-000000000020')->>'quote_id')::uuid);
insert into pos_refs values('square-attempt',(public.begin_pos_online_sale((select id from pos_refs where key='square-quote'),1,'fd700000-0000-4000-8000-000000000002','square@example.test','fd800000-0000-4000-8000-000000000021')->>'payment_attempt_id')::uuid);
reset role;
create function pg_temp.square_settlement(p_event text,p_hash text,p_status text default 'paid') returns table(updated boolean,reason text)
language sql as $$
 select result.* from public.pos_payment_attempts attempt join public.payment_transactions tx on tx.id=attempt.payment_transaction_id
 cross join lateral public.process_verified_payment_webhook('square','square_order_synthetic',p_event,'payment.updated',p_status,'{"source":"synthetic-square"}'::jsonb,
  tx.tenant_id,tx.order_id,tx.id,tx.provider_id,'square_merchant_synthetic',tx.amount_cents,tx.currency,p_hash) result
 where attempt.id=(select id from pos_refs where key='square-attempt')
$$;
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select lives_ok(format($$select public.attach_pos_payment_link(%L::uuid,'square_order_synthetic','https://sandbox.square.link/u/synthetic','bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')$$,(select id from pos_refs where key='square-attempt')),'Square order attaches to the actor-created payment attempt');
select lives_ok($$select * from pg_temp.square_settlement('square_event_synthetic',repeat('b',64))$$,'verified Square payment commits through the canonical ledger');
select lives_ok($$select * from pg_temp.square_settlement('square_event_synthetic',repeat('b',64))$$,'Square event replay preserves its immutable payload fingerprint');
select throws_ok($$select * from pg_temp.square_settlement('square_event_synthetic',repeat('c',64))$$,'23514','verified_payment_webhook_payload_digest_conflict','changed Square payload cannot reuse a processed event');
select lives_ok(format($$select public.reconcile_pos_payment_attempt(%L::uuid,'square_event_synthetic',now(),'paid','{"source":"synthetic-square-signed"}')$$,(select id from pos_refs where key='square-attempt')),'Square POS settlement follows the verified ledger');
select is((select reason from pg_temp.square_settlement('square_stale_synthetic',repeat('d',64),'pending')),'stale-transition-ignored','stale Square evidence cannot regress paid status');
reset role;
select is((select payment_status from public.orders where id=(select sale.order_id from public.pos_sales sale join public.pos_payment_attempts attempt on attempt.sale_id=sale.id where attempt.id=(select id from pos_refs where key='square-attempt'))),'paid','Square payment reaches the canonical order');
select is((select count(*)::integer from public.payment_transaction_reconciliation_proofs proof join public.pos_payment_attempts attempt on attempt.payment_transaction_id=proof.payment_transaction_id where attempt.id=(select id from pos_refs where key='square-attempt')),1,'Square replay creates exactly one durable reconciliation proof');
select * from finish();
rollback;
