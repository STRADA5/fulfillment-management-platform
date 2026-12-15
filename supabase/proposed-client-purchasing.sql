-- Local candidate. Uses existing approved buyer access and package receiving.
-- Does not grant buyer/tenant membership, debit supplier stock, or release quality holds.
begin;
create table app_private.client_supplier_accounts (
 id uuid primary key default gen_random_uuid(),
 supplier_tenant_id uuid not null references public.tenants(id),
 client_tenant_id uuid not null references public.tenants(id),
 buyer_account_id uuid not null unique references public.bulk_buyer_accounts(id),
 status text not null default 'pending' check(status in('pending','active','disabled')),
 version integer not null default 1 check(version>0),
 proposed_by uuid not null references auth.users(id), accepted_by uuid references auth.users(id),
 accepted_at timestamptz, expires_at timestamptz not null default now()+interval '30 days',
 created_at timestamptz not null default now(),check(supplier_tenant_id<>client_tenant_id)
);
create table app_private.client_supplier_sku_mappings (
 id uuid primary key default gen_random_uuid(), link_id uuid not null references app_private.client_supplier_accounts(id),
 source_variant_id uuid not null references public.product_variants(id),
 destination_variant_id uuid not null references public.product_variants(id),
 source_sku text not null,destination_sku text not null,units_per_pack integer not null check(units_per_pack in(1,6,10,12)),
 actor_user_id uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(link_id,source_variant_id,destination_variant_id)
);
create index client_supplier_accounts_client on app_private.client_supplier_accounts(client_tenant_id,status,created_at);
create index client_supplier_sku_source on app_private.client_supplier_sku_mappings(link_id,source_variant_id);
create table app_private.client_purchase_receiving_totals (
 source_line_id uuid primary key references public.order_items(id),
 link_id uuid not null references app_private.client_supplier_accounts(id),
 received_packages integer not null default 0 check(received_packages>=0),version integer not null default 0 check(version>=0)
);
create table app_private.client_purchase_receipts (
 id uuid primary key default gen_random_uuid(), source_line_id uuid not null references public.order_items(id),
 link_id uuid not null references app_private.client_supplier_accounts(id),
 package_receipt_id uuid not null unique references app_private.fulfillment_package_receipts(id),
 mapping_id uuid not null references app_private.client_supplier_sku_mappings(id),
 shipment_id uuid not null references public.shipments(id),
 package_count integer not null check(package_count>0),total_received integer not null check(total_received>=package_count),
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,created_at timestamptz not null default now(),
 unique(actor_user_id,request_id),unique(source_line_id,total_received)
);
alter table app_private.client_supplier_accounts enable row level security;
alter table app_private.client_supplier_sku_mappings enable row level security;
alter table app_private.client_purchase_receiving_totals enable row level security;
alter table app_private.client_purchase_receipts enable row level security;
revoke all on app_private.client_supplier_accounts,app_private.client_supplier_sku_mappings,app_private.client_purchase_receiving_totals,app_private.client_purchase_receipts from public,anon,authenticated,service_role;
create trigger client_supplier_sku_mapping_immutable before update or delete on app_private.client_supplier_sku_mappings for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger client_purchase_receipt_immutable before update or delete on app_private.client_purchase_receipts for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.require_client_purchase_actor(p_client uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();begin
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.wholesale.purchase')
 or not exists(select 1 from public.tenants where id=p_client and status='active' and deleted_at is null)
 then raise exception 'client_purchasing_access_required' using errcode='42501';end if;
 return actor;
end$$;
revoke all on function app_private.require_client_purchase_actor(uuid) from public,anon,authenticated,service_role;
create function app_private.require_client_supplier_manager(p_supplier uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();begin
 if not exists(select 1 from public.tenants where id=p_supplier and status='active' and deleted_at is null)
 or not (app_private.is_direct_tenant_owner(actor,p_supplier) or (
 app_private.has_fulfillment_client_capability(actor,p_supplier,'client.catalog.manage') and
 app_private.has_fulfillment_client_capability(actor,p_supplier,'client.pricing.manage')))
 then raise exception 'supplier_manager_required' using errcode='42501';end if;
 return actor;
end$$;
revoke all on function app_private.require_client_supplier_manager(uuid) from public,anon,authenticated,service_role;

create function public.read_client_supplier_setup(p_supplier uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_client_supplier_manager(p_supplier);accounts jsonb;begin
 if (select count(*) from public.bulk_buyer_accounts where tenant_id=p_supplier and active)>100 then raise exception 'client_supplier_listing_limit' using errcode='22023';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name) order by a.name,a.id),'[]') into accounts from public.bulk_buyer_accounts a
 where a.tenant_id=p_supplier and a.active and a.fulfillment_location_id is not null and not exists(select 1 from app_private.client_supplier_accounts l where l.buyer_account_id=a.id);
 return jsonb_build_object('supplier_id',p_supplier,'accounts',accounts);
end$$;
revoke all on function public.read_client_supplier_setup(uuid) from public,anon,service_role;
grant execute on function public.read_client_supplier_setup(uuid) to authenticated;

-- Serialize mutations against role/entitlement revocation; read-only listing does
-- not take row locks. The actor is checked again after every blocking wait.
create function app_private.lock_client_purchase_actor(p_client uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();begin
 perform 1 from public.fulfillment_client_entitlements where client_tenant_id=p_client for share;
 perform 1 from public.fulfillment_client_members where client_tenant_id=p_client and user_id=actor for share;
 perform 1 from public.tenants where id=p_client for share;
 return app_private.require_client_purchase_actor(p_client);
end$$;
revoke all on function app_private.lock_client_purchase_actor(uuid) from public,anon,authenticated,service_role;

create function public.propose_client_supplier_account(p_supplier uuid,p_client_code text,p_account uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_client_supplier_manager(p_supplier);client_id uuid;account public.bulk_buyer_accounts;payload jsonb;replay jsonb;link app_private.client_supplier_accounts;begin
 select id into client_id from public.tenants where slug=p_client_code and status='active' and deleted_at is null;
 select * into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_supplier and active for share;
 if client_id is null or client_id=p_supplier or account.id is null or account.fulfillment_location_id is null or not exists(
 select 1 from public.customers customer join auth.users u on lower(u.email)=lower(customer.email) and u.email_confirmed_at is not null
 join public.fulfillment_client_members m on m.user_id=u.id and m.client_tenant_id=client_id and m.status='active' and m.role='client_owner'
 where customer.id=account.customer_id and customer.tenant_id=p_supplier)
 then raise exception 'client_supplier_account_scope_invalid' using errcode='23514';end if;
 payload:=jsonb_build_object('supplier',p_supplier,'client',client_id,'account',p_account);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'propose_client_supplier',payload);if replay is not null then return replay;end if;
 perform app_private.require_client_supplier_manager(p_supplier);
 insert into app_private.client_supplier_accounts(supplier_tenant_id,client_tenant_id,buyer_account_id,proposed_by) values(p_supplier,client_id,p_account,actor) returning * into link;
 insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id) values(client_id,actor,'client_supplier_proposed',link.id);
 return app_private.finish_fulfillment_access_request(actor,p_request,'propose_client_supplier',payload,jsonb_build_object('id',link.id,'client_id',client_id,'status','pending','version',link.version));
end$$;
revoke all on function public.propose_client_supplier_account(uuid,text,uuid,uuid) from public,anon,service_role;
grant execute on function public.propose_client_supplier_account(uuid,text,uuid,uuid) to authenticated;

create function public.accept_client_supplier_account(p_client uuid,p_link uuid,p_version integer,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_client_purchase_actor(p_client);link app_private.client_supplier_accounts;payload jsonb;replay jsonb;begin
 payload:=jsonb_build_object('client',p_client,'link',p_link,'version',p_version);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'accept_client_supplier',payload);
 select * into link from app_private.client_supplier_accounts where id=p_link and client_tenant_id=p_client for update;
 if link.id is null or not exists(select 1 from public.bulk_buyer_members m join public.bulk_buyer_accounts a on a.id=m.account_id
 where m.account_id=link.buyer_account_id and m.user_id=actor and m.active and a.active and a.tenant_id=link.supplier_tenant_id)
 then raise exception 'approved_supplier_buyer_access_required' using errcode='42501';end if;
 perform app_private.lock_client_purchase_actor(p_client);
 if link.status='disabled' then raise exception 'client_supplier_link_changed' using errcode='42501';end if;
 if replay is not null then return replay;end if;
 if link.status<>'pending' or link.version is distinct from p_version or link.expires_at<=now() then raise exception 'client_supplier_link_changed' using errcode='40001';end if;
 update app_private.client_supplier_accounts set status='active',version=version+1,accepted_by=actor,accepted_at=clock_timestamp() where id=link.id returning * into link;
 insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id) values(p_client,actor,'client_supplier_accepted',link.id);
 return app_private.finish_fulfillment_access_request(actor,p_request,'accept_client_supplier',payload,jsonb_build_object('id',link.id,'client_id',p_client,'status','active','version',link.version));
end$$;
revoke all on function public.accept_client_supplier_account(uuid,uuid,integer,uuid) from public,anon,service_role;
grant execute on function public.accept_client_supplier_account(uuid,uuid,integer,uuid) to authenticated;

create function public.map_client_supplier_sku(p_client uuid,p_link uuid,p_source uuid,p_destination uuid,p_reviewed boolean,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_client_purchase_actor(p_client);link app_private.client_supplier_accounts;source record;destination record;payload jsonb;replay jsonb;mapping uuid;begin
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.catalog.manage') or p_reviewed is distinct from true then raise exception 'client_supplier_mapping_review_required' using errcode='42501';end if;
 select * into link from app_private.client_supplier_accounts where id=p_link and client_tenant_id=p_client and status='active' for share;
 if link.id is null then raise exception 'client_supplier_link_required' using errcode='42501';end if;
 select v.sku,vp.units_per_pack into source from public.product_variants v join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id where v.id=p_source and v.tenant_id=link.supplier_tenant_id and v.deleted_at is null;
 select v.sku,vp.units_per_pack into destination from public.product_variants v join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id where v.id=p_destination and v.tenant_id=p_client and v.deleted_at is null;
 if source.sku is null or destination.sku is null or source.units_per_pack<>destination.units_per_pack then raise exception 'client_supplier_pack_mapping_invalid' using errcode='23514';end if;
 payload:=jsonb_build_object('client',p_client,'link',p_link,'source',p_source,'destination',p_destination,'source_sku',source.sku,'destination_sku',destination.sku,'units_per_pack',source.units_per_pack);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'map_client_supplier_sku',payload);if replay is not null then return replay;end if;
 perform pg_advisory_xact_lock(hashtextextended('client-supplier-mapping:'||link.id::text||':'||p_source::text,0));
 if (select count(*) from app_private.client_supplier_sku_mappings where link_id=link.id and source_variant_id=p_source)>=100 then raise exception 'client_supplier_mapping_limit' using errcode='22023';end if;
 perform app_private.lock_client_purchase_actor(p_client);
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.catalog.manage') then raise exception 'client_supplier_mapping_review_required' using errcode='42501';end if;
 insert into app_private.client_supplier_sku_mappings(link_id,source_variant_id,destination_variant_id,source_sku,destination_sku,units_per_pack,actor_user_id) values(link.id,p_source,p_destination,source.sku,destination.sku,source.units_per_pack,actor) returning id into mapping;
 insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id) values(p_client,actor,'client_supplier_sku_mapped',mapping);
 return app_private.finish_fulfillment_access_request(actor,p_request,'map_client_supplier_sku',payload,jsonb_build_object('id',mapping,'client_id',p_client));
end$$;
revoke all on function public.map_client_supplier_sku(uuid,uuid,uuid,uuid,boolean,uuid) from public,anon,service_role;
grant execute on function public.map_client_supplier_sku(uuid,uuid,uuid,uuid,boolean,uuid) to authenticated;

create function public.read_client_purchase_workspace(p_client uuid,p_order uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=app_private.require_client_purchase_actor(p_client);suppliers jsonb;incoming jsonb;has_more boolean;begin
 if (select count(*) from app_private.client_supplier_accounts where client_tenant_id=p_client)>100 then raise exception 'client_supplier_listing_limit' using errcode='22023';end if;
 select coalesce(jsonb_agg(item order by name,id),'[]') into suppliers from (
 select t.name,l.id,jsonb_build_object('id',l.id,'supplier_id',t.id,'supplier_name',t.name,'account_id',a.id,'account_name',a.name,'status',l.status,'version',l.version,'portal_slug',p.slug,'currency',a.currency,'shipping_cents',a.shipping_cents,'tax_basis_points',a.tax_basis_points) item
 from app_private.client_supplier_accounts l join public.tenants t on t.id=l.supplier_tenant_id join public.bulk_buyer_accounts a on a.id=l.buyer_account_id and a.tenant_id=l.supplier_tenant_id join public.bulk_buyer_portals p on p.tenant_id=a.tenant_id where l.client_tenant_id=p_client order by t.name,l.id limit 100) rows;
 select coalesce(jsonb_agg(item order by created_at desc,id),'[]'),coalesce(max(total_count),0)>200 into incoming,has_more from (
 select oi.id,o.created_at,count(*) over() total_count,jsonb_build_object('id',oi.id,'link_id',l.id,'supplier_id',l.supplier_tenant_id,'supplier_name',supplier.name,'order_id',o.id,'order_number',o.order_number,'order_status',o.status,'payment_status',o.payment_status,
 'product_name',oi.product_name,'sku',coalesce(oi.sku,v.sku),'source_variant_id',oi.variant_id,'source_batch_id',oi.batch_id,'units_per_pack',vp.units_per_pack,
 'package_count',oi.quantity,'received_packages',coalesce(totals.received_packages,0),'receiving_version',coalesce(totals.version,0),
 'supplier_lot_number',coalesce(receipt.supplier_lot_number,b.lot_number),'manufactured_at',b.manufactured_at,'expires_at',b.expires_at,
 'shipped',shipment.id is not null and shipment.shipment_count=1,'tracking_number',shipment.tracking_number,'mappings',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'destination_variant_id',m.destination_variant_id,'sku',target.sku,'product_name',product.name,'units_per_pack',m.units_per_pack) order by m.created_at,m.id)
 from app_private.client_supplier_sku_mappings m join public.product_variants target on target.id=m.destination_variant_id and target.tenant_id=p_client and target.deleted_at is null
 join public.products product on product.id=target.product_id where m.link_id=l.id and m.source_variant_id=oi.variant_id),'[]'::jsonb)) item
 from app_private.client_supplier_accounts l join public.tenants supplier on supplier.id=l.supplier_tenant_id
 join public.bulk_buyer_orders purchase on purchase.account_id=l.buyer_account_id and purchase.tenant_id=l.supplier_tenant_id
 join public.orders o on o.id=purchase.order_id and o.tenant_id=l.supplier_tenant_id and o.created_at>=l.accepted_at and o.deleted_at is null
 join public.order_items oi on oi.order_id=o.id and oi.tenant_id=o.tenant_id
 join public.product_variants v on v.id=oi.variant_id and v.tenant_id=o.tenant_id
 left join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id
 left join public.batches b on b.id=oi.batch_id and b.tenant_id=o.tenant_id and b.variant_id=oi.variant_id and b.product_id=oi.product_id
 left join app_private.fulfillment_package_receipts receipt on receipt.batch_id=b.id
 left join app_private.client_purchase_receiving_totals totals on totals.source_line_id=oi.id and totals.link_id=l.id
 left join lateral(select s.id,s.tracking_number,count(*) over() shipment_count from public.shipments s where s.order_id=o.id and s.tenant_id=o.tenant_id and s.deleted_at is null and s.shipped_at is not null and s.status in('in_transit','delivered') order by s.created_at desc,s.id limit 1) shipment on true
 where l.client_tenant_id=p_client and l.status='active' and (p_order is null or o.id=p_order) order by o.created_at desc,oi.id limit 200) rows;
 return jsonb_build_object('client_id',p_client,'suppliers',suppliers,'incoming',incoming,'has_more',has_more);
end$$;
revoke all on function public.read_client_purchase_workspace(uuid,uuid) from public,anon,service_role;
grant execute on function public.read_client_purchase_workspace(uuid,uuid) to authenticated;

create function public.receive_client_purchase_packages(p_client uuid,p_line uuid,p_mapping uuid,p_location uuid,p_expected_version integer,p_total_received integer,p_labels_checked boolean,p_notes text,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_client_purchase_actor(p_client);payload jsonb;replay jsonb;line public.order_items;purchase public.bulk_buyer_orders;source_order public.orders;
 link app_private.client_supplier_accounts;mapping app_private.client_supplier_sku_mappings;totals app_private.client_purchase_receiving_totals;location public.fulfillment_locations;
 source_batch public.batches;shipment uuid;lot text;delta integer;receipt jsonb;result jsonb;begin
 if p_labels_checked is distinct from true or p_total_received is null or p_total_received<=0 or p_notes is null or length(p_notes)>2000 then raise exception 'client_purchase_receipt_review_required' using errcode='22023';end if;
 payload:=jsonb_build_object('client',p_client,'line',p_line,'mapping',p_mapping,'location',p_location,'version',p_expected_version,'total',p_total_received,'notes',p_notes);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'receive_client_purchase',payload);
 perform app_private.lock_client_purchase_actor(p_client);
 if replay is not null then return replay;end if;
 select * into line from public.order_items where id=p_line for share;
 select * into purchase from public.bulk_buyer_orders where order_id=line.order_id and tenant_id=line.tenant_id;
 select * into link from app_private.client_supplier_accounts where buyer_account_id=purchase.account_id and supplier_tenant_id=purchase.tenant_id and client_tenant_id=p_client and status='active' for share;
 if link.id is null then raise exception 'client_purchase_scope_invalid' using errcode='42501';end if;
 perform 1 from public.bulk_buyer_accounts where id=link.buyer_account_id and active for share;
 if not found then raise exception 'client_purchase_scope_invalid' using errcode='42501';end if;
 select * into source_order from public.orders where id=line.order_id and tenant_id=link.supplier_tenant_id and created_at>=link.accepted_at and deleted_at is null for update;
 select s.id into shipment from public.shipments s where s.order_id=source_order.id and s.tenant_id=source_order.tenant_id and s.deleted_at is null and s.shipped_at is not null and s.status in('in_transit','delivered') order by s.created_at desc,s.id limit 1 for share;
 if source_order.id is null or source_order.payment_status<>'paid' or source_order.status not in('shipped','delivered','completed') or shipment is null or source_order.compliance_hold
 or (select count(*) from public.shipments s where s.order_id=source_order.id and s.tenant_id=source_order.tenant_id and s.deleted_at is null and s.shipped_at is not null and s.status in('in_transit','delivered'))<>1
 then raise exception 'client_purchase_not_receivable' using errcode='23514';end if;
 select * into mapping from app_private.client_supplier_sku_mappings where id=p_mapping and link_id=link.id and source_variant_id=line.variant_id;
 if mapping.id is null then raise exception 'client_purchase_sku_mapping_required' using errcode='23514';end if;
 if not exists(select 1 from public.product_variants v join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id where v.id=mapping.destination_variant_id and v.tenant_id=p_client and v.sku=mapping.destination_sku and vp.units_per_pack=mapping.units_per_pack)
 or not exists(select 1 from public.product_variants v join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id where v.id=line.variant_id and v.tenant_id=link.supplier_tenant_id and v.sku=mapping.source_sku and vp.units_per_pack=mapping.units_per_pack)
 then raise exception 'client_purchase_pack_mapping_changed' using errcode='23514';end if;
 select * into source_batch from public.batches where id=line.batch_id and tenant_id=link.supplier_tenant_id and variant_id=line.variant_id and product_id=line.product_id and deleted_at is null for share;
 if source_batch.id is null then raise exception 'client_purchase_source_lot_required' using errcode='23514';end if;
 select coalesce((select r.supplier_lot_number from app_private.fulfillment_package_receipts r where r.batch_id=source_batch.id),source_batch.lot_number) into lot;
 select * into location from public.fulfillment_locations where id=p_location and status='active';
 perform app_private.require_fulfillment_package_receiver(p_client,location.provider_id,p_location);
 insert into app_private.client_purchase_receiving_totals(source_line_id,link_id) values(line.id,link.id) on conflict do nothing;
 select * into totals from app_private.client_purchase_receiving_totals where source_line_id=line.id for update;
 perform app_private.require_client_purchase_actor(p_client);
 if totals.link_id<>link.id or totals.version is distinct from p_expected_version or p_total_received<=totals.received_packages or p_total_received>line.quantity then raise exception 'client_purchase_receipt_changed' using errcode='40001';end if;
 delta:=p_total_received-totals.received_packages;
 -- The normal receiving transaction is the only stock writer. Its receipt remains
 -- quarantined. Source stock was handled by the supplier's original order.
 receipt:=public.receive_fulfillment_product_packages(p_client,location.provider_id,p_location,jsonb_build_object('variant_id',mapping.destination_variant_id,
 'receiving_reference','INCOMING-'||line.id::text||'-'||p_total_received::text,'supplier_lot_number',lot,'package_count',delta,
 'manufactured_at',source_batch.manufactured_at,'expires_at',source_batch.expires_at,'condition_notes',p_notes),gen_random_uuid());
 insert into app_private.client_purchase_receipts(source_line_id,link_id,package_receipt_id,mapping_id,shipment_id,package_count,total_received,actor_user_id,request_id)
 values(line.id,link.id,(receipt->>'receipt_id')::uuid,mapping.id,shipment,delta,p_total_received,actor,p_request);
 update app_private.client_purchase_receiving_totals set received_packages=p_total_received,version=version+1 where source_line_id=line.id returning * into totals;
 insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id,metadata) values(p_client,actor,'client_purchase_received',(receipt->>'receipt_id')::uuid,jsonb_build_object('supplier_order_id',source_order.id,'source_line_id',line.id,'shipment_id',shipment));
 result:=jsonb_build_object('client_id',p_client,'source_line_id',line.id,'receipt_id',receipt->>'receipt_id','batch_id',receipt->>'batch_id','package_count',delta,'total_received',totals.received_packages,'version',totals.version,'status','received_into_quarantine','source_stock_changed',false);
 return app_private.finish_fulfillment_access_request(actor,p_request,'receive_client_purchase',payload,result);
end$$;
revoke all on function public.receive_client_purchase_packages(uuid,uuid,uuid,uuid,integer,integer,boolean,text,uuid) from public,anon,service_role;
grant execute on function public.receive_client_purchase_packages(uuid,uuid,uuid,uuid,integer,integer,boolean,text,uuid) to authenticated;
commit;
