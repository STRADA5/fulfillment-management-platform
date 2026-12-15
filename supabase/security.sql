grant usage on schema public to authenticated,service_role;
alter table public.audit_logs enable row level security;
revoke all on public.audit_logs from public,anon,authenticated,service_role;
alter table public.batches enable row level security;
revoke all on public.batches from public,anon,authenticated,service_role;
alter table public.bulk_buyer_accounts enable row level security;
revoke all on public.bulk_buyer_accounts from public,anon,authenticated,service_role;
alter table public.bulk_buyer_audit enable row level security;
revoke all on public.bulk_buyer_audit from public,anon,authenticated,service_role;
alter table public.bulk_buyer_catalog enable row level security;
revoke all on public.bulk_buyer_catalog from public,anon,authenticated,service_role;
alter table public.bulk_buyer_members enable row level security;
revoke all on public.bulk_buyer_members from public,anon,authenticated,service_role;
alter table public.bulk_buyer_orders enable row level security;
revoke all on public.bulk_buyer_orders from public,anon,authenticated,service_role;
alter table public.bulk_buyer_portals enable row level security;
revoke all on public.bulk_buyer_portals from public,anon,authenticated,service_role;
alter table public.bulk_warehouse_members enable row level security;
revoke all on public.bulk_warehouse_members from public,anon,authenticated,service_role;
alter table public.customer_addresses enable row level security;
revoke all on public.customer_addresses from public,anon,authenticated,service_role;
alter table public.customers enable row level security;
revoke all on public.customers from public,anon,authenticated,service_role;
alter table public.discount_codes enable row level security;
revoke all on public.discount_codes from public,anon,authenticated,service_role;
alter table public.email_campaigns enable row level security;
revoke all on public.email_campaigns from public,anon,authenticated,service_role;
alter table public.email_events enable row level security;
revoke all on public.email_events from public,anon,authenticated,service_role;
alter table public.email_segments enable row level security;
revoke all on public.email_segments from public,anon,authenticated,service_role;
alter table public.email_template_versions enable row level security;
revoke all on public.email_template_versions from public,anon,authenticated,service_role;
alter table public.email_templates enable row level security;
revoke all on public.email_templates from public,anon,authenticated,service_role;
alter table public.fulfillment_access_audit enable row level security;
revoke all on public.fulfillment_access_audit from public,anon,authenticated,service_role;
alter table public.fulfillment_access_request_receipts enable row level security;
revoke all on public.fulfillment_access_request_receipts from public,anon,authenticated,service_role;
alter table public.fulfillment_client_entitlements enable row level security;
revoke all on public.fulfillment_client_entitlements from public,anon,authenticated,service_role;
alter table public.fulfillment_client_members enable row level security;
revoke all on public.fulfillment_client_members from public,anon,authenticated,service_role;
alter table public.fulfillment_client_purchasing_links enable row level security;
revoke all on public.fulfillment_client_purchasing_links from public,anon,authenticated,service_role;
alter table public.fulfillment_client_relationships enable row level security;
revoke all on public.fulfillment_client_relationships from public,anon,authenticated,service_role;
alter table public.fulfillment_client_services enable row level security;
revoke all on public.fulfillment_client_services from public,anon,authenticated,service_role;
alter table public.fulfillment_linked_order_events enable row level security;
revoke all on public.fulfillment_linked_order_events from public,anon,authenticated,service_role;
alter table public.fulfillment_linked_orders enable row level security;
revoke all on public.fulfillment_linked_orders from public,anon,authenticated,service_role;
alter table public.fulfillment_location_addresses enable row level security;
revoke all on public.fulfillment_location_addresses from public,anon,authenticated,service_role;
alter table public.fulfillment_location_assignments enable row level security;
revoke all on public.fulfillment_location_assignments from public,anon,authenticated,service_role;
alter table public.fulfillment_locations enable row level security;
revoke all on public.fulfillment_locations from public,anon,authenticated,service_role;
alter table public.fulfillment_order_obligations enable row level security;
revoke all on public.fulfillment_order_obligations from public,anon,authenticated,service_role;
alter table public.fulfillment_order_split_groups enable row level security;
revoke all on public.fulfillment_order_split_groups from public,anon,authenticated,service_role;
alter table public.fulfillment_order_split_members enable row level security;
revoke all on public.fulfillment_order_split_members from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_accounts enable row level security;
revoke all on public.fulfillment_provider_accounts from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_export_requests enable row level security;
revoke all on public.fulfillment_provider_export_requests from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_members enable row level security;
revoke all on public.fulfillment_provider_members from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_onboarding enable row level security;
revoke all on public.fulfillment_provider_onboarding from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_profiles enable row level security;
revoke all on public.fulfillment_provider_profiles from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_recovery_events enable row level security;
revoke all on public.fulfillment_provider_recovery_events from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_services enable row level security;
revoke all on public.fulfillment_provider_services from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_software_entitlements enable row level security;
revoke all on public.fulfillment_provider_software_entitlements from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_support_cases enable row level security;
revoke all on public.fulfillment_provider_support_cases from public,anon,authenticated,service_role;
alter table public.fulfillment_return_lines enable row level security;
revoke all on public.fulfillment_return_lines from public,anon,authenticated,service_role;
alter table public.fulfillment_returns enable row level security;
revoke all on public.fulfillment_returns from public,anon,authenticated,service_role;
alter table public.fulfillment_sku_mappings enable row level security;
revoke all on public.fulfillment_sku_mappings from public,anon,authenticated,service_role;
alter table public.fulfillment_staff_invitations enable row level security;
revoke all on public.fulfillment_staff_invitations from public,anon,authenticated,service_role;
alter table public.fulfillment_stock_balances enable row level security;
revoke all on public.fulfillment_stock_balances from public,anon,authenticated,service_role;
alter table public.fulfillment_stock_ledger enable row level security;
revoke all on public.fulfillment_stock_ledger from public,anon,authenticated,service_role;
alter table public.fulfillment_transfer_events enable row level security;
revoke all on public.fulfillment_transfer_events from public,anon,authenticated,service_role;
alter table public.fulfillment_transfer_lines enable row level security;
revoke all on public.fulfillment_transfer_lines from public,anon,authenticated,service_role;
alter table public.fulfillment_transfers enable row level security;
revoke all on public.fulfillment_transfers from public,anon,authenticated,service_role;
alter table public.fulfillment_user_codes enable row level security;
revoke all on public.fulfillment_user_codes from public,anon,authenticated,service_role;
alter table public.inventory_automation_settings enable row level security;
revoke all on public.inventory_automation_settings from public,anon,authenticated,service_role;
alter table public.marketing_templates enable row level security;
revoke all on public.marketing_templates from public,anon,authenticated,service_role;
alter table public.order_inventory_reservations enable row level security;
revoke all on public.order_inventory_reservations from public,anon,authenticated,service_role;
alter table public.order_items enable row level security;
revoke all on public.order_items from public,anon,authenticated,service_role;
alter table public.order_payment_records enable row level security;
revoke all on public.order_payment_records from public,anon,authenticated,service_role;
alter table public.order_payment_review_holds enable row level security;
revoke all on public.order_payment_review_holds from public,anon,authenticated,service_role;
alter table public.order_status_events enable row level security;
revoke all on public.order_status_events from public,anon,authenticated,service_role;
alter table public.orders enable row level security;
revoke all on public.orders from public,anon,authenticated,service_role;
alter table public.payment_provider_secrets enable row level security;
revoke all on public.payment_provider_secrets from public,anon,authenticated,service_role;
alter table public.payment_providers enable row level security;
revoke all on public.payment_providers from public,anon,authenticated,service_role;
alter table public.payment_transaction_reconciliation_proofs enable row level security;
revoke all on public.payment_transaction_reconciliation_proofs from public,anon,authenticated,service_role;
alter table public.payment_transactions enable row level security;
revoke all on public.payment_transactions from public,anon,authenticated,service_role;
alter table public.platform_managed_fulfillment_documents enable row level security;
revoke all on public.platform_managed_fulfillment_documents from public,anon,authenticated,service_role;
alter table public.platform_members enable row level security;
revoke all on public.platform_members from public,anon,authenticated,service_role;
alter table public.pos_cash_events enable row level security;
revoke all on public.pos_cash_events from public,anon,authenticated,service_role;
alter table public.pos_hardware_capabilities enable row level security;
revoke all on public.pos_hardware_capabilities from public,anon,authenticated,service_role;
alter table public.pos_hardware_payment_attempts enable row level security;
revoke all on public.pos_hardware_payment_attempts from public,anon,authenticated,service_role;
alter table public.pos_hardware_payment_events enable row level security;
revoke all on public.pos_hardware_payment_events from public,anon,authenticated,service_role;
alter table public.pos_organization_tier_prices enable row level security;
revoke all on public.pos_organization_tier_prices from public,anon,authenticated,service_role;
alter table public.pos_payment_attempts enable row level security;
revoke all on public.pos_payment_attempts from public,anon,authenticated,service_role;
alter table public.pos_payment_events enable row level security;
revoke all on public.pos_payment_events from public,anon,authenticated,service_role;
alter table public.pos_payment_links enable row level security;
revoke all on public.pos_payment_links from public,anon,authenticated,service_role;
alter table public.pos_quote_lines enable row level security;
revoke all on public.pos_quote_lines from public,anon,authenticated,service_role;
alter table public.pos_quotes enable row level security;
revoke all on public.pos_quotes from public,anon,authenticated,service_role;
alter table public.pos_reader_registrations enable row level security;
revoke all on public.pos_reader_registrations from public,anon,authenticated,service_role;
alter table public.pos_refund_attempts enable row level security;
revoke all on public.pos_refund_attempts from public,anon,authenticated,service_role;
alter table public.pos_register_assignments enable row level security;
revoke all on public.pos_register_assignments from public,anon,authenticated,service_role;
alter table public.pos_register_sessions enable row level security;
revoke all on public.pos_register_sessions from public,anon,authenticated,service_role;
alter table public.pos_registers enable row level security;
revoke all on public.pos_registers from public,anon,authenticated,service_role;
alter table public.pos_returns enable row level security;
revoke all on public.pos_returns from public,anon,authenticated,service_role;
alter table public.pos_sale_lines enable row level security;
revoke all on public.pos_sale_lines from public,anon,authenticated,service_role;
alter table public.pos_sales enable row level security;
revoke all on public.pos_sales from public,anon,authenticated,service_role;
alter table public.pos_tax_coverages enable row level security;
revoke all on public.pos_tax_coverages from public,anon,authenticated,service_role;
alter table public.product_categories enable row level security;
revoke all on public.product_categories from public,anon,authenticated,service_role;
alter table public.product_images enable row level security;
revoke all on public.product_images from public,anon,authenticated,service_role;
alter table public.product_variants enable row level security;
revoke all on public.product_variants from public,anon,authenticated,service_role;
alter table public.products enable row level security;
revoke all on public.products from public,anon,authenticated,service_role;
alter table public.profiles enable row level security;
revoke all on public.profiles from public,anon,authenticated,service_role;
alter table public.shipment_events enable row level security;
revoke all on public.shipment_events from public,anon,authenticated,service_role;
alter table public.shipments enable row level security;
revoke all on public.shipments from public,anon,authenticated,service_role;
alter table public.stripe_financial_events enable row level security;
revoke all on public.stripe_financial_events from public,anon,authenticated,service_role;
alter table public.tenant_email_brand_profiles enable row level security;
revoke all on public.tenant_email_brand_profiles from public,anon,authenticated,service_role;
alter table public.tenant_email_provider_connections enable row level security;
revoke all on public.tenant_email_provider_connections from public,anon,authenticated,service_role;
alter table public.tenant_fulfillment_rate_cards enable row level security;
revoke all on public.tenant_fulfillment_rate_cards from public,anon,authenticated,service_role;
alter table public.tenant_fulfillment_requests enable row level security;
revoke all on public.tenant_fulfillment_requests from public,anon,authenticated,service_role;
alter table public.tenant_managed_fulfillment_addenda enable row level security;
revoke all on public.tenant_managed_fulfillment_addenda from public,anon,authenticated,service_role;
alter table public.tenant_managed_fulfillment_programs enable row level security;
revoke all on public.tenant_managed_fulfillment_programs from public,anon,authenticated,service_role;
alter table public.tenant_managed_fulfillment_work_orders enable row level security;
revoke all on public.tenant_managed_fulfillment_work_orders from public,anon,authenticated,service_role;
alter table public.tenant_members enable row level security;
revoke all on public.tenant_members from public,anon,authenticated,service_role;
alter table public.tenant_package_presets enable row level security;
revoke all on public.tenant_package_presets from public,anon,authenticated,service_role;
alter table public.tenant_service_agreements enable row level security;
revoke all on public.tenant_service_agreements from public,anon,authenticated,service_role;
alter table public.tenants enable row level security;
revoke all on public.tenants from public,anon,authenticated,service_role;
alter table public.webhook_events enable row level security;
revoke all on public.webhook_events from public,anon,authenticated,service_role;
revoke all on schema app_private from public,anon,authenticated,service_role;
do $acl$ declare signature text;routine oid;begin
 foreach signature in array ARRAY['app_private.apply_fulfillment_stock_delta(uuid,uuid,uuid,uuid,integer,text,text,uuid,uuid,uuid)','app_private.assign_fulfillment_user_code()','app_private.begin_fulfillment_access_request(uuid,uuid,text,jsonb)','app_private.can_manage_fulfillment_client_staff(uuid,uuid,text)','app_private.can_operate_pos_register(uuid,uuid)','app_private.can_work_fulfillment_location(uuid,uuid,text[])','app_private.consume_pos_quote(uuid,uuid,integer,text,text)','app_private.disable_revoked_fulfillment_purchasing_link()','app_private.enforce_fulfillment_client_staff_limit()','app_private.enforce_pos_organization_pricing()','app_private.ensure_fulfillment_user_code(uuid)','app_private.finish_fulfillment_access_request(uuid,uuid,text,jsonb,jsonb)','app_private.fulfillment_role_capabilities(text)','app_private.fulfillment_source_matches_order(uuid,uuid)','app_private.fulfillment_usage_evidence_is_allowed(jsonb)','app_private.guard_shipment_tracking_email_hold()','app_private.has_fulfillment_client_capability(uuid,uuid,text)','app_private.has_fulfillment_provider_capability(uuid,uuid,text)','app_private.is_direct_tenant_owner(uuid,uuid)','app_private.is_fulfillment_client_manager(uuid,uuid)','app_private.is_fulfillment_platform_admin(uuid)','app_private.is_fulfillment_provider_manager(uuid,uuid)','app_private.is_valid_timezone_name(text)','app_private.lock_payment_oauth_v2(uuid)','app_private.normalize_customer_profile_phone(text)','app_private.normalize_merch_partner_identity(text)','app_private.normalize_sms_phone(text)','app_private.pos_tier_line_total(integer,integer,integer)','app_private.reject_fulfillment_immutable_change()','app_private.reject_fulfillment_reconciliation_proof_mutation()','app_private.reject_order_payment_record_mutation()','app_private.require_active_fulfillment_relationship(uuid,uuid,uuid,text)','app_private.require_bulk_seller(uuid)','app_private.require_fulfillment_actor()','app_private.require_fulfillment_workspace(uuid)','app_private.valid_bulk_price_tiers(jsonb)','app_private.validate_customer_profile_source_url(text)','app_private.validate_fulfillment_stock_location(uuid,uuid,uuid)','public.accept_fulfillment_client_relationship(uuid,integer,uuid)','public.accept_fulfillment_staff_invitation(uuid,integer,uuid)','public.activate_pos_reader_registration(uuid,uuid,uuid,uuid,uuid,text,text,uuid,jsonb)','public.assign_pos_register(uuid,uuid,text,text,integer,uuid)','public.attach_pos_hardware_checkout(uuid,text,jsonb)','public.attach_pos_payment_link(uuid,text,text,text)','public.begin_pos_hardware_sale(uuid,integer,uuid,uuid)','public.begin_pos_online_sale(uuid,integer,uuid,text,uuid)','public.close_pos_register_session(uuid,integer,integer,uuid)','public.complete_fulfillment_provider_export(uuid,text,text,jsonb,timestamptz)','public.complete_pos_cash_sale(uuid,integer,uuid,integer,uuid)','public.configure_fulfillment_provider_profile(uuid,text,text,text,text,integer,uuid)','public.configure_pos_hardware_capability(uuid,uuid,text,text,integer,uuid)','public.configure_pos_tax_coverage(uuid,text,text,integer,uuid)','public.create_fulfillment_location(text,uuid,uuid,text,text,text,text,jsonb,uuid)','public.create_pos_register(uuid,uuid,text,text,boolean,uuid)','public.decide_fulfillment_sku_mapping(uuid,text,integer,uuid)','public.dispatch_fulfillment_transfer(uuid,integer,uuid)','public.initialize_fulfillment_batch_stock(uuid,uuid,uuid,uuid,uuid)','public.invite_fulfillment_staff(text,uuid,uuid,text,text,timestamptz,uuid)','public.invite_fulfillment_staff_v2(text,uuid,uuid,text,text,uuid)','public.is_fulfillment_invitation_email_eligible(uuid)','public.link_fulfillment_order_workflow(uuid,uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid)','public.link_fulfillment_purchasing_account(uuid,uuid,uuid)','public.list_fulfillment_access_contexts()','public.list_fulfillment_admin_overview()','public.list_fulfillment_pending_invitations()','public.list_fulfillment_pending_relationships()','public.list_fulfillment_workspaces()','public.manage_bulk_buyer(uuid,text,jsonb)','public.open_fulfillment_provider_support_case(uuid,uuid,text,text,text,uuid)','public.open_pos_register_session(uuid,integer,uuid)','public.pos_quote_v1(uuid,uuid,uuid,text,text,text,jsonb,integer,uuid)','public.pos_quote_v2(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid)','public.pos_quote_v3(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid)','public.process_payment_webhook(text,text,text,text,text,jsonb,uuid,uuid,uuid,uuid,text,integer,text)','public.process_stripe_financial_event(uuid,uuid,text,text,uuid,uuid,text,text,text,integer,text,integer,text,text,text,text,timestamptz,text)','public.process_verified_payment_webhook(text,text,text,text,text,jsonb,uuid,uuid,uuid,uuid,text,integer,text,text)','public.propose_fulfillment_sku_mapping(uuid,uuid,uuid,uuid)','public.read_fulfillment_access_management(uuid,uuid)','public.read_fulfillment_inventory_configuration(uuid,uuid)','public.read_fulfillment_linked_orders(uuid)','public.read_fulfillment_operations(uuid)','public.read_fulfillment_operations_v2(uuid,text,text,integer)','public.read_fulfillment_packing_sheet(uuid,uuid)','public.read_fulfillment_provider_readiness(uuid)','public.read_fulfillment_stock_workspace(uuid,uuid)','public.read_fulfillment_workspace_profile(uuid)','public.read_my_fulfillment_user_code()','public.read_pos_hardware_workspace(uuid)','public.read_pos_seller_workspace(uuid)','public.read_pos_seller_workspace_v2(uuid)','public.read_pos_workspace(uuid)','public.receive_fulfillment_return(uuid,uuid,jsonb,uuid)','public.receive_fulfillment_transfer(uuid,integer,jsonb,uuid)','public.reconcile_pos_hardware_attempt(uuid,text,timestamptz,text,jsonb)','public.reconcile_pos_payment_attempt(uuid,text,timestamptz,text,jsonb)','public.record_bulk_warehouse_shipment(uuid,uuid,text,text)','public.record_fulfillment_link_cancellation(uuid,integer,uuid)','public.record_fulfillment_provider_recovery_event(uuid,text,text,jsonb,uuid)','public.record_fulfillment_tracking(uuid,uuid,uuid,text,text)','public.register_fulfillment_order_split(uuid,jsonb,uuid)','public.register_fulfillment_provider(uuid,text,text[],uuid)','public.release_order_inventory_reservations(uuid)','public.request_fulfillment_client_relationship(uuid,uuid,text[],uuid)','public.request_fulfillment_provider_export(uuid,text,text,uuid)','public.request_fulfillment_transfer(uuid,uuid,boolean,jsonb,uuid)','public.request_pos_refund(uuid,integer,text,uuid)','public.review_fulfillment_provider_readiness(uuid,text,text,text,jsonb,boolean,integer,uuid)','public.revoke_fulfillment_client_relationship(uuid,integer,uuid)','public.revoke_fulfillment_staff_invitation(uuid,integer,uuid)','public.revoke_oauth_payment_provider(text,text,text,text,text,timestamptz)','public.set_fulfillment_location_assignment(uuid,text,uuid,text,text,integer,uuid)','public.set_fulfillment_provider_software_entitlement(uuid,text,integer,uuid)','public.set_fulfillment_provider_status(uuid,text,integer,uuid)','public.set_fulfillment_staff_status(uuid,text,text,integer,uuid)','public.transfer_fulfillment_client_ownership(uuid,uuid,integer,integer,uuid)','public.update_fulfillment_workspace_profile(uuid,text,text,timestamptz)']::text[] loop
 routine:=to_regprocedure(signature);
 if routine is null then raise exception 'standalone_required_routine_missing: %',signature;end if;
 if exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=routine and d.deptype='e') then raise exception 'standalone_extension_routine_collision: %',signature;end if;
 execute format('revoke all on function %s from public,anon,authenticated,service_role',routine::regprocedure);
 end loop;end $acl$;


grant execute on function public.process_payment_webhook(
  text, text, text, text, text, jsonb, uuid, uuid, uuid, uuid, text, integer, text
)
to service_role;

grant execute on function public.release_order_inventory_reservations(uuid) to service_role;

grant execute on function app_private.lock_payment_oauth_v2(uuid)
to service_role;

grant execute on function app_private.lock_payment_oauth_v2(uuid)
to service_role;

grant execute on function public.revoke_oauth_payment_provider(
  text, text, text, text, text, timestamptz
) to service_role;

grant execute on function public.process_verified_payment_webhook(
  text, text, text, text, text, jsonb, uuid, uuid, uuid, uuid, text, integer, text, text
) to service_role;

grant execute on function public.process_payment_webhook(
  text, text, text, text, text, jsonb, uuid, uuid, uuid, uuid, text, integer, text
) to service_role;

grant execute on function public.process_payment_webhook(
  text, text, text, text, text, jsonb,
  uuid, uuid, uuid, uuid, text, integer, text
)
to service_role;


grant execute on function app_private.normalize_customer_profile_phone(text)
  to service_role;

grant execute on function app_private.normalize_sms_phone(text)
  to service_role;

grant execute on function public.process_stripe_financial_event(uuid,uuid,text,text,uuid,uuid,text,text,text,integer,text,integer,text,text,text,text,timestamptz,text) to service_role;

grant execute on function public.record_bulk_warehouse_shipment(uuid,uuid,text,text) to authenticated;

grant execute on function public.list_fulfillment_workspaces() to authenticated;

grant execute on function public.record_fulfillment_tracking(uuid,uuid,uuid,text,text) to authenticated;

grant execute on function public.read_fulfillment_operations(uuid) to authenticated;

grant execute on function public.register_fulfillment_provider(uuid,text,text[],uuid) to authenticated;

grant execute on function public.request_fulfillment_client_relationship(uuid,uuid,text[],uuid) to authenticated;

grant execute on function public.accept_fulfillment_client_relationship(uuid,integer,uuid) to authenticated;

grant execute on function public.revoke_fulfillment_client_relationship(uuid,integer,uuid) to authenticated;

grant execute on function public.link_fulfillment_purchasing_account(uuid,uuid,uuid) to authenticated;

grant execute on function public.invite_fulfillment_staff(text,uuid,uuid,text,text,timestamptz,uuid) to authenticated;

grant execute on function public.accept_fulfillment_staff_invitation(uuid,integer,uuid) to authenticated;

grant execute on function public.revoke_fulfillment_staff_invitation(uuid,integer,uuid) to authenticated;

grant execute on function public.set_fulfillment_staff_status(uuid,text,text,integer,uuid) to authenticated;

grant execute on function public.list_fulfillment_access_contexts() to authenticated;

grant execute on function public.invite_fulfillment_staff_v2(text,uuid,uuid,text,text,uuid) to authenticated;

grant execute on function public.set_fulfillment_provider_status(uuid,text,integer,uuid) to authenticated;

grant execute on function public.transfer_fulfillment_client_ownership(uuid,uuid,integer,integer,uuid) to authenticated;

grant execute on function public.list_fulfillment_pending_invitations() to authenticated;

grant execute on function public.list_fulfillment_pending_relationships() to authenticated;

grant execute on function public.is_fulfillment_invitation_email_eligible(uuid) to service_role;

grant execute on function public.list_fulfillment_admin_overview() to authenticated;

grant execute on function public.read_fulfillment_access_management(uuid,uuid) to authenticated;

grant execute on function public.create_fulfillment_location(text,uuid,uuid,text,text,text,text,jsonb,uuid) to authenticated;

grant execute on function public.set_fulfillment_location_assignment(uuid,text,uuid,text,text,integer,uuid) to authenticated;

grant execute on function public.propose_fulfillment_sku_mapping(uuid,uuid,uuid,uuid) to authenticated;

grant execute on function public.decide_fulfillment_sku_mapping(uuid,text,integer,uuid) to authenticated;

grant execute on function public.read_fulfillment_inventory_configuration(uuid,uuid) to authenticated;

grant execute on function public.initialize_fulfillment_batch_stock(uuid,uuid,uuid,uuid,uuid) to authenticated;

grant execute on function public.request_fulfillment_transfer(uuid,uuid,boolean,jsonb,uuid) to authenticated;

grant execute on function public.dispatch_fulfillment_transfer(uuid,integer,uuid) to authenticated;

grant execute on function public.receive_fulfillment_transfer(uuid,integer,jsonb,uuid) to authenticated;

grant execute on function public.read_fulfillment_stock_workspace(uuid,uuid) to authenticated;

grant execute on function public.register_fulfillment_order_split(uuid,jsonb,uuid) to authenticated;

grant execute on function public.link_fulfillment_order_workflow(uuid,uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid) to authenticated;

grant execute on function public.record_fulfillment_link_cancellation(uuid,integer,uuid) to authenticated;

grant execute on function public.receive_fulfillment_return(uuid,uuid,jsonb,uuid) to authenticated;

grant execute on function public.read_fulfillment_linked_orders(uuid) to authenticated;

grant execute on function public.configure_pos_tax_coverage(uuid,text,text,integer,uuid),public.create_pos_register(uuid,uuid,text,text,boolean,uuid),
 public.assign_pos_register(uuid,uuid,text,text,integer,uuid),public.open_pos_register_session(uuid,integer,uuid),
 public.pos_quote_v1(uuid,uuid,uuid,text,text,text,jsonb,integer,uuid),public.complete_pos_cash_sale(uuid,integer,uuid,integer,uuid),
 public.begin_pos_online_sale(uuid,integer,uuid,text,uuid),public.close_pos_register_session(uuid,integer,integer,uuid),
 public.request_pos_refund(uuid,integer,text,uuid),public.read_pos_workspace(uuid) to authenticated;

grant execute on function public.attach_pos_payment_link(uuid,text,text,text),public.reconcile_pos_payment_attempt(uuid,text,timestamptz,text,jsonb) to service_role;

grant execute on function public.configure_pos_hardware_capability(uuid,uuid,text,text,integer,uuid),public.begin_pos_hardware_sale(uuid,integer,uuid,uuid),public.read_pos_hardware_workspace(uuid) to authenticated;

grant execute on function public.activate_pos_reader_registration(uuid,uuid,uuid,uuid,uuid,text,text,uuid,jsonb),public.attach_pos_hardware_checkout(uuid,text,jsonb),public.reconcile_pos_hardware_attempt(uuid,text,timestamptz,text,jsonb) to service_role;

grant execute on function public.configure_fulfillment_provider_profile(uuid,text,text,text,text,integer,uuid),public.review_fulfillment_provider_readiness(uuid,text,text,text,jsonb,boolean,integer,uuid),public.set_fulfillment_provider_software_entitlement(uuid,text,integer,uuid),public.open_fulfillment_provider_support_case(uuid,uuid,text,text,text,uuid),public.request_fulfillment_provider_export(uuid,text,text,uuid),public.record_fulfillment_provider_recovery_event(uuid,text,text,jsonb,uuid),public.read_fulfillment_provider_readiness(uuid) to authenticated;
grant execute on function public.complete_fulfillment_provider_export(uuid,text,text,jsonb,timestamptz) to service_role;

grant execute on function public.list_fulfillment_access_contexts() to authenticated;

grant execute on function public.list_fulfillment_workspaces() to authenticated;

grant execute on function public.pos_quote_v2(uuid, uuid, uuid, text, text, text, jsonb, integer, jsonb, uuid) to authenticated;

grant execute on function public.read_pos_seller_workspace(uuid) to authenticated;

grant execute on function public.pos_quote_v3(
  uuid, uuid, uuid, text, text, text, jsonb, integer, jsonb, uuid, uuid
) to authenticated;

grant execute on function public.list_fulfillment_access_contexts() to authenticated;

grant execute on function public.list_fulfillment_workspaces() to authenticated;

grant execute on function public.read_fulfillment_workspace_profile(uuid),
  public.update_fulfillment_workspace_profile(uuid,text,text,timestamptz) to authenticated;

grant execute on function public.read_fulfillment_operations_v2(uuid,text,text,integer) to authenticated;

grant execute on function public.read_pos_seller_workspace_v2(uuid) to authenticated;

grant execute on function public.read_my_fulfillment_user_code() to authenticated;

grant execute on function public.read_fulfillment_packing_sheet(uuid,uuid) to authenticated;
