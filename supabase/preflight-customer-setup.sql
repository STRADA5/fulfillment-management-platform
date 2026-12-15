-- Diagnostic metadata for the already-approved fictional workspace only.
-- No identities, permissions, pricing approvals or application data are changed.
begin read only;
select jsonb_build_object(
  'existing_test_identity_present',exists(select 1 from auth.users where email='strada.test@example.com'),
  'existing_test_identity_confirmed',exists(select 1 from auth.users where email='strada.test@example.com' and email_confirmed_at is not null),
  'direct_seller_access',exists(select 1 from public.tenant_members m join public.tenants t on t.id=m.tenant_id
    join auth.users u on u.id=m.user_id
    where u.email='strada.test@example.com' and t.id='c85d46dd-78d6-414d-90eb-04b76e1a64d4'
    and m.role in ('owner','admin') and m.status='active' and m.access_origin='tenant'
    and t.status='active' and t.deleted_at is null),
  'pricing_approval_present',exists(select 1 from app_private.organization_pricing_settings
    where tenant_id='c85d46dd-78d6-414d-90eb-04b76e1a64d4'),
  'portal_present',exists(select 1 from public.bulk_buyer_portals where tenant_id='c85d46dd-78d6-414d-90eb-04b76e1a64d4'),
  'buyer_account_count',(select count(*) from public.bulk_buyer_accounts where tenant_id='c85d46dd-78d6-414d-90eb-04b76e1a64d4'),
  'product_count',(select count(*) from public.products where tenant_id='c85d46dd-78d6-414d-90eb-04b76e1a64d4')
);
rollback;
