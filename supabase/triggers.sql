

drop trigger if exists set_platform_members_updated_at on public.platform_members;


drop trigger if exists set_payment_provider_secrets_updated_at on public.payment_provider_secrets;

drop trigger if exists set_inventory_automation_settings_updated_at on public.inventory_automation_settings;


drop trigger if exists set_tenant_fulfillment_requests_updated_at on public.tenant_fulfillment_requests;


drop trigger if exists enforce_tenant_member_plan_limit on public.tenant_members;


drop trigger if exists enforce_tenant_product_plan_limit on public.products;


drop trigger if exists enqueue_paid_order_side_effects on public.payment_transactions;


drop trigger if exists protect_email_campaign_lifecycle on public.email_campaigns;


drop trigger if exists protect_order_shippo_lifecycle on public.orders;


drop trigger if exists protect_payment_provider_identity on public.payment_providers;

drop trigger if exists protect_email_event_snapshot on public.email_events;

drop trigger if exists protect_email_campaign_lifecycle on public.email_campaigns;


drop trigger if exists protect_discount_usage_count on public.discount_codes;

drop trigger if exists protect_discount_usage_count on public.discount_codes;

drop trigger if exists sync_order_operations_delivery_status on public.email_events;

drop trigger if exists protect_profile_email_update on public.profiles;


drop trigger if exists protect_discount_usage_count on public.discount_codes;

drop trigger if exists protect_email_event_snapshot on public.email_events;

drop trigger if exists protect_email_campaign_lifecycle on public.email_campaigns;


drop trigger if exists set_tenant_fulfillment_requests_updated_at on public.tenant_fulfillment_requests;


drop trigger if exists enforce_tenant_member_plan_limit on public.tenant_members;


drop trigger if exists enforce_tenant_product_plan_limit on public.products;
-- source: supabase/migrations/20260720180000_fulfillment_usage_ledger_foundation.sql


create trigger reject_fulfillment_reconciliation_proof_update
before update or delete on public.payment_transaction_reconciliation_proofs
for each row execute function app_private.reject_fulfillment_reconciliation_proof_mutation();


drop trigger if exists protect_tenant_launch_approval_fields on public.tenants;


drop trigger if exists enforce_initial_implementation_payment_access on public.tenants;


drop trigger if exists enforce_tenant_member_plan_limit on public.tenant_members;


drop trigger if exists record_platform_acquisition_activation_on_tenant on public.tenants;

drop trigger if exists set_marketing_campaign_html on public.email_campaigns;

drop trigger if exists populate_marketing_email_html_snapshot on public.email_events;


drop trigger if exists protect_email_brand_profile_version on public.tenant_email_brand_profiles;

drop trigger if exists protect_email_template_version on public.email_template_versions;

drop trigger if exists validate_email_template_active_version on public.email_templates;

drop trigger if exists validate_customer_email_event_contract on public.email_events;

drop trigger if exists a_customer_email_taxonomy_cutover on public.payment_transactions;


drop trigger if exists guard_connection_bound_customer_email_outcome on public.email_events;
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


create trigger enforce_order_payment_records_append_only
before update or delete on public.order_payment_records
for each row execute function app_private.reject_order_payment_record_mutation();

drop trigger if exists guard_shipment_tracking_email_hold on public.email_events;
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql

create trigger guard_shipment_tracking_email_hold
before insert on public.email_events
for each row execute function app_private.guard_shipment_tracking_email_hold();


drop trigger if exists sync_customer_sms_consent on public.customers;


drop trigger if exists enqueue_strada_vitality_paid_sms on public.orders;


drop trigger if exists enqueue_strada_vitality_shipment_sms on public.shipments;


drop trigger if exists sync_customer_marketing_sms_consent on public.customers;

drop trigger if exists guard_govx_verified_discount_code on public.discount_codes;

drop trigger if exists redact_govx_order_email_metadata on public.email_events;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create trigger enforce_fulfillment_client_staff_limit
before insert or update of client_tenant_id, status on public.fulfillment_client_members
for each row execute function app_private.enforce_fulfillment_client_staff_limit();
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql


create trigger disable_revoked_fulfillment_purchasing_link
after update of status on public.fulfillment_client_relationships
for each row execute function app_private.disable_revoked_fulfillment_purchasing_link();
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql

create trigger protect_fulfillment_stock_ledger before update or delete on public.fulfillment_stock_ledger
  for each row execute function app_private.reject_fulfillment_immutable_change();
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql

create trigger protect_fulfillment_transfer_events before update or delete on public.fulfillment_transfer_events
  for each row execute function app_private.reject_fulfillment_immutable_change();
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

create trigger protect_fulfillment_linked_order_events before update or delete on public.fulfillment_linked_order_events
 for each row execute function app_private.reject_fulfillment_immutable_change();
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create trigger protect_pos_cash_events before update or delete on public.pos_cash_events for each row execute function app_private.reject_fulfillment_immutable_change();
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create trigger protect_pos_payment_events before update or delete on public.pos_payment_events for each row execute function app_private.reject_fulfillment_immutable_change();
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql

create trigger enforce_pos_organization_pricing
before insert on public.pos_quotes
for each row execute function app_private.enforce_pos_organization_pricing();
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger protect_fulfillment_user_codes before update or delete on public.fulfillment_user_codes
for each row execute function app_private.reject_fulfillment_immutable_change();
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_provider_member_code after insert on public.fulfillment_provider_members for each row execute function app_private.assign_fulfillment_user_code('user_id');
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_client_member_code after insert on public.fulfillment_client_members for each row execute function app_private.assign_fulfillment_user_code('user_id');
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_platform_member_code after insert on public.platform_members for each row execute function app_private.assign_fulfillment_user_code('user_id');
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_bulk_member_code after insert on public.bulk_buyer_members for each row execute function app_private.assign_fulfillment_user_code('user_id');
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_bulk_operator_code after insert on public.bulk_warehouse_members for each row execute function app_private.assign_fulfillment_user_code('user_id');
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_bulk_order_actor_code after insert on public.bulk_buyer_orders for each row execute function app_private.assign_fulfillment_user_code('requested_by');
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_pos_order_actor_code after insert on public.pos_sales for each row execute function app_private.assign_fulfillment_user_code('actor_user_id');
