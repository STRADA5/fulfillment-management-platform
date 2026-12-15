-- Additive backorder checkout. Install after shared-stock live payment and
-- client purchasing. No account, catalog approval, stock or merchant is created.
begin;
create table app_private.supplier_backorders (
 order_id uuid primary key references public.orders(id),
 account_id uuid not null references public.bulk_buyer_accounts(id),
 request_id uuid not null, actor_id uuid not null references auth.users(id),
 review jsonb not null, created_at timestamptz not null default clock_timestamp(),
 unique(account_id,request_id)
);
create table app_private.supplier_backorder_payments (
 order_id uuid primary key references app_private.supplier_backorders(order_id),
 transaction_id uuid not null unique references public.payment_transactions(id)
);
create table app_private.supplier_backorder_allocations (
 order_id uuid primary key references app_private.supplier_backorders(order_id),
 request_id uuid not null, actor_id uuid not null references auth.users(id),
 selection jsonb not null, created_at timestamptz not null default clock_timestamp()
);
alter table app_private.supplier_backorders enable row level security;
alter table app_private.supplier_backorder_payments enable row level security;
alter table app_private.supplier_backorder_allocations enable row level security;
revoke all on app_private.supplier_backorders,app_private.supplier_backorder_payments,app_private.supplier_backorder_allocations from public,anon,authenticated,service_role;
create trigger supplier_backorders_immutable before update or delete on app_private.supplier_backorders for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger supplier_backorder_payments_immutable before update or delete on app_private.supplier_backorder_payments for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger supplier_backorder_allocations_immutable before update or delete on app_private.supplier_backorder_allocations for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.supplier_backorder_state(p_order uuid) returns text
language sql stable security invoker set search_path='' as $$
 select case when o.status in('cancelled','refunded') then o.status
  when o.compliance_hold or o.payment_status in('failed','refunded')
   or exists(select 1 from public.order_payment_review_holds h where h.order_id=o.id and h.status='open')
   or exists(select 1 from app_private.supplier_backorder_payments a join public.payment_transactions t on t.id=a.transaction_id where a.order_id=o.id and (t.refunded_amount_cents>0 or t.stripe_dispute_status is not null)) then 'payment_review'
  when exists(select 1 from app_private.supplier_backorder_allocations a where a.order_id=o.id) then 'stock_allocated'
  when o.payment_status='paid' then 'paid_awaiting_stock' else 'awaiting_payment' end
 from public.orders o where o.id=p_order
$$;
revoke all on function app_private.supplier_backorder_state(uuid) from public,anon,authenticated,service_role;

create function app_private.supplier_backorder_pack_terms(p_account public.bulk_buyer_accounts,p_variant uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare terms jsonb;catalog public.bulk_buyer_catalog;offer app_private.shared_stock_checkout_offers;policy app_private.mixed_kit_policy_events;
begin
 terms:=app_private.current_shared_stock_checkout_pack(p_account,p_variant);
 -- Ordinary supplier catalogs work without the pilot's assembly policy. Keep
 -- explicit buyer-specific publication and independent package price approval.
 select * into catalog from public.bulk_buyer_catalog c where c.account_id=p_account.id and c.tenant_id=p_account.tenant_id
  and c.variant_id=p_variant and c.active and c.pack_price_event_id=(terms->>'price_event_id')::uuid
  and c.unit_price_cents=(terms->>'unit_price_cents')::integer and c.minimum_quantity=(terms->>'minimum_quantity')::integer
  and c.quantity_increment=(terms->>'quantity_increment')::integer and c.price_tiers='[]'::jsonb
  and c.maximum_quantity<=(terms->>'maximum_quantity')::integer order by c.id limit 1 for share nowait;
 if catalog.id is not null then
  return terms||jsonb_build_object('catalog_approval_id',catalog.id,'catalog_version',catalog.version,'maximum_quantity',catalog.maximum_quantity,
   'name',(select name from public.products where id=(terms->>'product_id')::uuid));
 end if;
 -- Preserve previously reviewed assemble-to-order offerings too; do not grant
 -- the account a catalog or a policy simply because its company was created.
 policy:=app_private.current_shared_stock_checkout_policy(p_account);
 select * into offer from app_private.shared_stock_checkout_offers where account_id=p_account.id and variant_id=p_variant order by created_at desc,id desc limit 1 for share nowait;
 if offer.id is null or not offer.approved or offer.policy_id<>policy.id or offer.terms is distinct from terms then raise exception 'backorder_catalog_approval_required' using errcode='23514';end if;
 return terms||jsonb_build_object('offer_id',offer.id,'policy_id',policy.id,'name',(select name from public.products where id=(terms->>'product_id')::uuid));
end$$;
revoke all on function app_private.supplier_backorder_pack_terms(public.bulk_buyer_accounts,uuid) from public,anon,authenticated,service_role;

create function app_private.supplier_backorder_review(p_account uuid,p_selection jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare account public.bulk_buyer_accounts:=app_private.lock_customer_order_intent_account(p_account);
 review jsonb;catalog jsonb;entry record;terms jsonb;lines jsonb:='[]';available integer;quantity integer;
 subtotal bigint:=0;tax bigint;address jsonb;
begin
 perform app_private.require_buyer_commerce_account(account);
 if jsonb_typeof(p_selection) is distinct from 'object' or p_selection='{}' or (select count(*) from jsonb_object_keys(p_selection))>50 then raise exception 'backorder_selection_invalid' using errcode='22023';end if;
 catalog:=public.read_bulk_buyer_portal(null,p_account);
 for entry in select * from jsonb_each(p_selection) order by key loop
  if entry.key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' or jsonb_typeof(entry.value)<>'number'
   or entry.value::text !~ '^[1-9][0-9]{0,5}$' or entry.value::text::numeric>100000 then raise exception 'backorder_quantity_invalid' using errcode='22023';end if;
  quantity:=entry.value::text::integer;terms:=app_private.supplier_backorder_pack_terms(account,entry.key::uuid);
  if quantity<(terms->>'minimum_quantity')::integer or quantity>(terms->>'maximum_quantity')::integer or mod(quantity-(terms->>'minimum_quantity')::integer,(terms->>'quantity_increment')::integer)<>0 then raise exception 'backorder_quantity_invalid' using errcode='23514';end if;
  select coalesce(max((c->>'quantity_available')::integer),0) into available
   from jsonb_array_elements(catalog->'catalog') c where c->>'variant_id'=entry.key;
  if available >= quantity then
   raise exception 'backorder_stock_available_use_normal_checkout' using errcode='23514';end if;
  subtotal:=subtotal+quantity::bigint*(terms->>'unit_price_cents')::bigint;
  lines:=lines||jsonb_build_array(terms||jsonb_build_object('quantity',quantity));
 end loop;
 tax:=round(subtotal::numeric*account.tax_basis_points/10000);
 if subtotal+account.shipping_cents+tax>2000000000 then raise exception 'backorder_total_out_of_range' using errcode='22003';end if;
 select jsonb_build_object('name',coalesce(a.name,account.name),'line1',a.line1,'line2',a.line2,'city',a.city,'region',a.region,'postal_code',a.postal_code,'country',a.country) into address from public.customer_addresses a where a.id=account.address_id and a.tenant_id=account.tenant_id and a.customer_id=account.customer_id and a.deleted_at is null;
 review:=jsonb_build_object('account_id',p_account,'account_version',account.commercial_version,'selection',p_selection,'lines',lines,'currency',account.currency,
  'subtotal_cents',subtotal,'shipping_cents',account.shipping_cents,'tax_cents',tax,'total_cents',subtotal+account.shipping_cents+tax,
  'shipping_address',address,'source_context',app_private.buyer_source_target_context(account.tenant_id,account.fulfillment_location_id));
 perform app_private.require_buyer_commerce_account(account);
 return review||jsonb_build_object('payment_terms','full_payment_upfront','fulfillment','backordered',
  'stock_reserved',false,'delivery_date',null);
end$$;
revoke all on function app_private.supplier_backorder_review(uuid,jsonb) from public,anon,authenticated,service_role;

create function public.supplier_backorder_checkout(p_account uuid,p_request uuid,p_operation text,p_payload jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account public.bulk_buyer_accounts:=app_private.lock_customer_order_intent_account(p_account);
 actor uuid:=app_private.require_customer_portal_actor();saved app_private.supplier_backorders;
 review jsonb;document jsonb;offers jsonb:='[]';orders jsonb;row record;line jsonb;
 order_key uuid;number text;provider uuid;payment public.payment_transactions;available integer;catalog jsonb;
begin
 if p_operation is null or p_operation not in('list','review','confirm','read') then raise exception 'backorder_operation_invalid' using errcode='22023';end if;
 if p_operation in('read','confirm') and p_request is null then raise exception 'backorder_request_required' using errcode='22023';end if;
 if p_operation in('read','confirm') then
  select * into saved from app_private.supplier_backorders where account_id=p_account and request_id=p_request;
  if saved.order_id is not null and saved.actor_id<>actor then raise exception 'backorder_request_denied' using errcode='42501';end if;
 end if;
 if p_operation='confirm' and saved.order_id is null then
  perform app_private.require_buyer_commerce_account(account);
  if p_payload is null or p_request is null then raise exception 'backorder_review_required' using errcode='22023';end if;
  review:=app_private.supplier_backorder_review(p_account,p_payload->'selection');
  if review is distinct from p_payload then raise exception 'backorder_review_changed' using errcode='40001';end if;
  if exists(select 1 from app_private.customer_order_intents where account_id=p_account and request_id=p_request)
   or exists(select 1 from app_private.shared_stock_checkout_requests where account_id=p_account and request_id=p_request)
   or exists(select 1 from public.bulk_buyer_orders where account_id=p_account and request_id=p_request) then
   raise exception 'backorder_request_conflict' using errcode='23505';end if;
  -- A backorder is only confirmed when this buyer has an approved live payment
  -- path. No unpaid preorder is presented as ready for collection.
  select s.provider_id into provider from app_private.shared_stock_live_payment_accounts s
   join public.payment_providers p on p.id=s.provider_id and p.tenant_id=account.tenant_id
   where s.account_id=p_account and p.provider_type='stripe_direct' and p.environment='live'
    and p.status='active' and p.onboarding_status='connected' and p.health_status='healthy' and p.deleted_at is null
    and p.config_public @> '{"merchantAccountVerified":true,"webhookVerified":true}' for share of s,p;
  if provider is null then raise exception 'backorder_live_payment_setup_required' using errcode='23514';end if;
  order_key:=gen_random_uuid();number:='BO-'||upper(substr(replace(order_key::text,'-',''),1,12));
  insert into public.orders(id,tenant_id,customer_id,order_number,email,status,payment_status,currency,
   subtotal_cents,shipping_cents,tax_cents,total_cents,shipping_address,notes)
  select order_key,account.tenant_id,account.customer_id,number,u.email,'awaiting_payment','pending','USD',
   (review->>'subtotal_cents')::integer,(review->>'shipping_cents')::integer,(review->>'tax_cents')::integer,(review->>'total_cents')::integer,
   jsonb_build_object('name',coalesce(a.name,account.name),'line1',a.line1,'line2',a.line2,'city',a.city,'region',a.region,'postal_code',a.postal_code,'country',a.country),
   'Backorder. Full payment upfront; awaiting released stock. Delivery date not yet confirmed.'
   from auth.users u join public.customer_addresses a on a.id=account.address_id and a.tenant_id=account.tenant_id and a.customer_id=account.customer_id and a.deleted_at is null where u.id=actor;
  if not found then raise exception 'backorder_address_unavailable' using errcode='23514';end if;
  insert into public.bulk_buyer_orders(order_id,tenant_id,account_id,requested_by,request_id,request_payload)
   values(order_key,account.tenant_id,p_account,actor,p_request,jsonb_build_object('source','supplier_backorder','review',review));
  insert into app_private.supplier_backorders(order_id,account_id,request_id,actor_id,review)
   values(order_key,p_account,p_request,actor,review) returning * into saved;
  for line in select value from jsonb_array_elements(review->'lines') loop
   insert into public.order_items(tenant_id,order_id,product_id,variant_id,product_name,sku,quantity,unit_price_cents,total_cents)
    values(account.tenant_id,order_key,(line->>'product_id')::uuid,(line->>'variant_id')::uuid,
     line->>'name',line->>'sku',(line->>'quantity')::integer,(line->>'unit_price_cents')::integer,
     (line->>'quantity')::integer*(line->>'unit_price_cents')::integer);
  end loop;
  insert into public.order_status_events(tenant_id,order_id,status,note,actor_user_id,actor_label)
   values(account.tenant_id,order_key,'awaiting_payment','Backordered — full payment upfront. No stock reserved.',actor,'Buyer portal');
  insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id) values(account.tenant_id,actor,'backorder_confirmed',order_key);
  perform app_private.require_buyer_commerce_account(account);
 elsif p_operation='confirm' and saved.review is distinct from p_payload then
  raise exception 'backorder_request_conflict' using errcode='23505';
 end if;
 if p_operation in('read','confirm') and saved.order_id is not null then
  select jsonb_build_object('request_id',saved.request_id,'order_id',o.id,'order_number',o.order_number,'review',saved.review,
   'payment_status',o.payment_status,'status',app_private.supplier_backorder_state(o.id),
   'payment_provider',s.provider_id,'payment_started',exists(select 1 from app_private.supplier_backorder_payments a where a.order_id=o.id)) into document
   from public.orders o left join app_private.shared_stock_live_payment_accounts s on s.account_id=p_account where o.id=saved.order_id and o.tenant_id=account.tenant_id and o.deleted_at is null;
 elsif p_operation='review' then
  review:=app_private.supplier_backorder_review(p_account,p_payload);
 elsif p_operation='list' then
  perform app_private.require_buyer_commerce_account(account);
  catalog:=public.read_bulk_buyer_portal(null,p_account);
  for row in select variant_id from (select variant_id from app_private.shared_stock_checkout_offers where account_id=p_account
   union select variant_id from public.bulk_buyer_catalog where account_id=p_account and active) candidates order by variant_id limit 101 loop
   if jsonb_array_length(offers)>=100 then raise exception 'backorder_catalog_limit' using errcode='22023';end if;
   begin
    review:=app_private.supplier_backorder_pack_terms(account,row.variant_id);
    select coalesce(max((c->>'quantity_available')::integer),0) into available from jsonb_array_elements(catalog->'catalog') c where c->>'variant_id'=row.variant_id::text;
    if available=0 then offers:=offers||jsonb_build_array(review||jsonb_build_object('quantity',1,'availability','backordered'));end if;
   exception when check_violation then null; -- revoked/stale approvals are unavailable, never guessed
   end;
  end loop;
  select coalesce(jsonb_agg(x.document order by x.created_at desc,x.order_id),'[]') into orders from (
   select b.created_at,b.order_id,jsonb_build_object('request_id',b.request_id,'order_number',o.order_number,'total_cents',o.total_cents,'payment_status',o.payment_status,
    'status',app_private.supplier_backorder_state(o.id)) document
   from app_private.supplier_backorders b join public.orders o on o.id=b.order_id and o.deleted_at is null
   where b.account_id=p_account and b.actor_id=actor order by b.created_at desc,b.order_id limit 50) x;
 end if;
 perform app_private.require_buyer_account_access(account);
 return jsonb_build_object('account_id',p_account,'actor_id',actor,'offers',offers,'orders',coalesce(orders,'[]'),'review',case when p_operation='review' then review else null end,'document',document,
  'payment_ready',exists(select 1 from app_private.shared_stock_live_payment_accounts s join public.payment_providers p on p.id=s.provider_id and p.tenant_id=account.tenant_id
   where s.account_id=p_account and p.provider_type='stripe_direct' and p.environment='live' and p.status='active' and p.onboarding_status='connected' and p.health_status='healthy' and p.deleted_at is null
   and p.config_public @> '{"merchantAccountVerified":true,"webhookVerified":true}'));
exception when lock_not_available then raise exception 'backorder_busy' using errcode='40001';
end$$;
revoke all on function public.supplier_backorder_checkout(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.supplier_backorder_checkout(uuid,uuid,text,jsonb) to authenticated;

create function public.begin_supplier_backorder_payment(p_account uuid,p_request uuid,p_provider uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account public.bulk_buyer_accounts:=app_private.lock_customer_order_intent_account(p_account);
 actor uuid:=app_private.require_customer_portal_actor();retail public.orders;tx public.payment_transactions;
begin
 perform app_private.require_buyer_commerce_account(account);
 perform 1 from app_private.shared_stock_live_payment_accounts s join public.payment_providers p on p.id=s.provider_id and p.tenant_id=account.tenant_id
  where s.account_id=p_account and p.id=p_provider and p.environment='live' and p.provider_type='stripe_direct' and p.status='active'
  and p.onboarding_status='connected' and p.health_status='healthy' and p.deleted_at is null
  and p.config_public @> '{"merchantAccountVerified":true,"webhookVerified":true}' for share of s,p;
 if not found then raise exception 'backorder_live_payment_setup_required' using errcode='42501';end if;
 select o.* into retail from public.orders o join app_private.supplier_backorders b on b.order_id=o.id
  join app_private.shared_stock_live_payment_accounts s on s.account_id=b.account_id and s.enabled_at<=b.created_at
  where b.account_id=p_account and b.request_id=p_request and b.actor_id=actor and o.tenant_id=account.tenant_id for update of o;
 if retail.id is null or retail.status<>'awaiting_payment' or retail.payment_status<>'pending' or retail.deleted_at is not null or retail.compliance_hold
  or retail.currency<>'USD' or retail.total_cents<=0 then raise exception 'backorder_payment_order_unavailable' using errcode='23514';end if;
 select t.* into tx from app_private.supplier_backorder_payments b join public.payment_transactions t on t.id=b.transaction_id where b.order_id=retail.id;
 if tx.id is null then
  if exists(select 1 from public.payment_transactions where order_id=retail.id) then raise exception 'backorder_payment_requires_review' using errcode='23514';end if;
  insert into public.payment_transactions(tenant_id,order_id,provider_id,provider_type,amount_cents,currency)
   values(retail.tenant_id,retail.id,p_provider,'stripe_direct',retail.total_cents,'USD') returning * into tx;
  insert into app_private.supplier_backorder_payments values(retail.id,tx.id);
 end if;
 if tx.provider_id is distinct from p_provider or tx.status<>'pending' or tx.amount_cents<>retail.total_cents or tx.currency<>'USD'
  or (tx.external_id is null and tx.created_at<=clock_timestamp()-interval '15 minutes') then raise exception 'backorder_payment_requires_review' using errcode='23514';end if;
 return jsonb_build_object('tenant_id',retail.tenant_id,'order_id',retail.id,'payment_transaction_id',tx.id,'amount_cents',tx.amount_cents,'created_at',tx.created_at,'external_id',tx.external_id);
end$$;
revoke all on function public.begin_supplier_backorder_payment(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.begin_supplier_backorder_payment(uuid,uuid,uuid) to authenticated;

create function public.attach_supplier_backorder_session(p_transaction uuid,p_provider uuid,p_session text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'backorder_session_denied' using errcode='42501';end if;
 if p_session is null or p_session !~ '^cs_live_[a-zA-Z0-9]+$' then raise exception 'backorder_session_invalid' using errcode='22023';end if;
 update public.payment_transactions t set external_id=p_session,updated_at=clock_timestamp() from app_private.supplier_backorder_payments b
  where t.id=p_transaction and b.transaction_id=t.id and b.order_id=t.order_id and t.provider_id=p_provider and t.status='pending'
   and (t.external_id is null or t.external_id=p_session);
 if not found then raise exception 'backorder_session_changed' using errcode='23514';end if;
 return true;
end$$;
revoke all on function public.attach_supplier_backorder_session(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.attach_supplier_backorder_session(uuid,uuid,text) to service_role;

-- Payment is not stock. Neither an order status edit nor a generic linking or
-- shipping screen may route a paid backorder around its allocation requirement.
create function app_private.guard_unallocated_backorder() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid;begin
 if tg_table_name='orders' then target:=new.id;elsif tg_table_name='shipments' then target:=new.order_id;else target:=new.retail_order_id;end if;
 if exists(select 1 from app_private.supplier_backorders where order_id=target)
 and not exists(select 1 from app_private.supplier_backorder_allocations where order_id=target) then
  if tg_table_name<>'orders' or new.status in('processing','shipped','delivered','completed') then raise exception 'backorder_awaiting_released_stock' using errcode='23514';end if;
 end if;
 return new;
end$$;
revoke all on function app_private.guard_unallocated_backorder() from public,anon,authenticated,service_role;
create trigger guard_unallocated_backorder_status before update on public.orders for each row execute function app_private.guard_unallocated_backorder();
create trigger guard_unallocated_backorder_shipment before insert or update on public.shipments for each row execute function app_private.guard_unallocated_backorder();
create trigger guard_unallocated_backorder_link before insert or update on public.fulfillment_linked_orders for each row execute function app_private.guard_unallocated_backorder();

create function public.read_supplier_backorders(p_owner uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.lock_customer_access_approval_actor(p_owner);orders jsonb;begin
 select coalesce(jsonb_agg(x.document order by x.created_at,x.order_id),'[]') into orders from (
  select b.order_id,b.created_at,jsonb_build_object('order_id',b.order_id,'order_number',o.order_number,'account_name',a.name,
   'payment_status',o.payment_status,'payment_review',app_private.supplier_backorder_state(o.id)='payment_review','total_cents',o.total_cents,'allocated',exists(select 1 from app_private.supplier_backorder_allocations r where r.order_id=b.order_id),
   'lines',(select jsonb_agg(jsonb_build_object('id',i.id,'product_name',i.product_name,'sku',i.sku,'quantity',i.quantity,
    'batches',coalesce((select jsonb_agg(jsonb_build_object('id',lot.id,'lot',lot.lot_number,'expires_at',lot.expires_at,
     'quantity',least(lot.quantity_available,balance.quantity_on_hand)) order by lot.expires_at,lot.id)
      from public.batches lot join public.fulfillment_stock_balances balance on balance.batch_id=lot.id and balance.stock_owner_tenant_id=p_owner and balance.location_id=a.fulfillment_location_id
      where lot.tenant_id=p_owner and lot.variant_id=i.variant_id and lot.product_id=i.product_id and lot.status='available'
       and lot.deleted_at is null and lot.expires_at>current_date and lot.quantity_available>=i.quantity and balance.quantity_on_hand>=i.quantity),'[]')) order by i.id)
    from public.order_items i where i.order_id=o.id and i.tenant_id=p_owner)) document
  from app_private.supplier_backorders b join public.orders o on o.id=b.order_id and o.tenant_id=p_owner and o.deleted_at is null
  join public.bulk_buyer_accounts a on a.id=b.account_id where o.status not in('cancelled','refunded') and not exists(select 1 from app_private.supplier_backorder_allocations allocated where allocated.order_id=o.id)
  order by b.created_at,b.order_id limit 100) x;
 return jsonb_build_object('owner_id',p_owner,'orders',orders);
end$$;
revoke all on function public.read_supplier_backorders(uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_supplier_backorders(uuid) to authenticated;

create function public.allocate_supplier_backorder(p_owner uuid,p_order uuid,p_selection jsonb,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.lock_customer_access_approval_actor(p_owner);account public.bulk_buyer_accounts;
 retail public.orders;saved app_private.supplier_backorder_allocations;backorder app_private.supplier_backorders;
 location public.fulfillment_locations;relationship uuid;line public.order_items;batch public.batches;balance public.fulfillment_stock_balances;
 preview jsonb;linked uuid:=gen_random_uuid();selected_batch uuid;result jsonb;
begin
 if p_order is null or p_request is null or jsonb_typeof(p_selection) is distinct from 'object' or p_selection='{}' then raise exception 'backorder_allocation_input_invalid' using errcode='22023';end if;
 select * into backorder from app_private.supplier_backorders where order_id=p_order;
 select * into account from public.bulk_buyer_accounts where id=backorder.account_id and tenant_id=p_owner for update nowait;
 if account.id is null then raise exception 'backorder_allocation_denied' using errcode='42501';end if;
 select * into retail from public.orders where id=p_order and tenant_id=p_owner for update nowait;
 select * into saved from app_private.supplier_backorder_allocations where order_id=p_order;
 if saved.order_id is not null then
  if (saved.actor_id,saved.request_id,saved.selection) is distinct from (actor,p_request,p_selection) then raise exception 'backorder_allocation_conflict' using errcode='23505';end if;
  return jsonb_build_object('order_id',p_order,'request_id',p_request,'status','stock_allocated');
 end if;
 if retail.id is null or retail.deleted_at is not null or retail.compliance_hold or retail.status<>'paid' or retail.payment_status<>'paid'
  or exists(select 1 from public.shipments where order_id=p_order) or exists(select 1 from public.fulfillment_linked_orders where retail_order_id=p_order)
  or exists(select 1 from public.order_payment_review_holds h where h.order_id=p_order and h.tenant_id=p_owner and h.status='open')
  or not exists(select 1 from app_private.supplier_backorder_payments p join public.payment_transactions t on t.id=p.transaction_id and t.order_id=p_order and t.tenant_id=p_owner
   join public.payment_transaction_reconciliation_proofs proof on proof.payment_transaction_id=t.id and proof.order_id=t.order_id and proof.tenant_id=t.tenant_id
   join public.payment_providers provider on provider.id=t.provider_id and provider.tenant_id=p_owner and provider.environment='live' and provider.provider_type='stripe_direct'
   where p.order_id=p_order and t.status='paid' and t.refunded_amount_cents=0 and t.stripe_dispute_status is null and t.amount_cents=retail.total_cents and t.currency=retail.currency
    and proof.amount_cents=t.amount_cents and proof.currency=t.currency and proof.payment_provider_id=t.provider_id and proof.event_type='checkout.session.completed') then
   raise exception 'backorder_verified_payment_required' using errcode='23514';end if;
 if (select count(*) from jsonb_object_keys(p_selection))<>(select count(*) from public.order_items where order_id=p_order) then raise exception 'backorder_complete_allocation_required' using errcode='23514';end if;
 select * into location from public.fulfillment_locations where id=account.fulfillment_location_id and status='active' for share nowait;
 perform app_private.validate_fulfillment_stock_location(p_owner,location.provider_id,location.id);
 if location.provider_id is not null then
  select id into relationship from public.fulfillment_client_relationships where provider_id=location.provider_id and client_tenant_id=p_owner and status='active' for share nowait;
  perform app_private.require_active_fulfillment_relationship(relationship,location.provider_id,p_owner,'fulfillment');end if;
 -- Read and lock every actual lot before making any allocation. Each purchased
 -- line has one exact dispatched lot, compatible with client receipt tracing.
 for line in select * from public.order_items where order_id=p_order and tenant_id=p_owner order by id for update nowait loop
  selected_batch:=(p_selection->>line.id::text)::uuid;
  preview:=public.read_fulfillment_buyer_catalog_review(p_owner,account.id,line.variant_id,selected_batch);
  select * into batch from public.batches where id=selected_batch and tenant_id=p_owner for update nowait;
  select * into balance from public.fulfillment_stock_balances where id=(preview->'source'->>'balance_id')::uuid for update nowait;
  if batch.id is null or batch.variant_id<>line.variant_id or batch.product_id<>line.product_id or batch.status<>'available'
   or batch.deleted_at is not null or batch.expires_at is null or batch.expires_at<=current_date or batch.quantity_available<line.quantity
   or balance.stock_owner_tenant_id<>p_owner or balance.location_id<>location.id or balance.custodian_provider_id is distinct from location.provider_id or balance.quantity_on_hand<line.quantity
   then raise exception 'backorder_released_stock_required' using errcode='23514';end if;
 end loop;
 insert into app_private.supplier_backorder_allocations values(p_order,p_request,actor,p_selection,clock_timestamp());
 for line in select * from public.order_items where order_id=p_order and tenant_id=p_owner order by id loop
  selected_batch:=(p_selection->>line.id::text)::uuid;
  update public.batches set quantity_available=quantity_available-line.quantity,updated_at=clock_timestamp() where id=selected_batch and quantity_available>=line.quantity;
  if not found then raise exception 'backorder_stock_changed' using errcode='40001';end if;
  perform app_private.apply_fulfillment_stock_delta(p_owner,location.provider_id,location.id,selected_batch,-line.quantity,'bulk_order_reserve','bulk_buyer_order',p_order,p_request,actor);
  update public.order_items set batch_id=selected_batch,updated_at=clock_timestamp() where id=line.id;
  insert into public.order_inventory_reservations(tenant_id,order_id,order_item_id,batch_id,quantity,status,expires_at)
   values(p_owner,p_order,line.id,selected_batch,line.quantity,'allocated','infinity');
 end loop;
 insert into public.fulfillment_linked_orders(id,client_tenant_id,provider_id,relationship_id,retail_order_id,stock_source_location_id,fulfillment_method,workflow,status,created_by)
  values(linked,p_owner,location.provider_id,relationship,p_order,location.id,'shipment',case when location.provider_id is null then 'local' else 'client_warehouse' end,'active',actor);
 insert into public.fulfillment_order_obligations(linked_order_id,obligation_kind,source_order_id,amount_cents,status)
  values(linked,'retail_revenue',p_order,retail.total_cents,'provider_observed'),(linked,'fulfillment_fee',null,null,'unpriced');
 insert into public.fulfillment_linked_order_events(linked_order_id,event_type,to_status,to_version,actor_user_id,request_id,evidence)
  values(linked,'linked','active',1,actor,p_request,jsonb_build_object('source','paid_backorder_stock_allocation'));
 insert into public.order_status_events(tenant_id,order_id,status,note,actor_user_id,actor_label)
  values(p_owner,p_order,'paid','Backorder fully allocated from reviewed released stock; ready for packing.',actor,'Warehouse manager');
 perform app_private.lock_customer_access_approval_actor(p_owner);
 return jsonb_build_object('order_id',p_order,'request_id',p_request,'status','stock_allocated');
exception when lock_not_available then raise exception 'backorder_allocation_busy' using errcode='40001';
end$$;
revoke all on function public.allocate_supplier_backorder(uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.allocate_supplier_backorder(uuid,uuid,jsonb,uuid) to authenticated;

create function public.read_supplier_backorder_allocation(p_owner uuid,p_order uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform app_private.lock_customer_access_approval_actor(p_owner);
 return (select jsonb_build_object('order_id',a.order_id,'request_id',a.request_id,'actor_id',a.actor_id,'selection',a.selection,'status','stock_allocated')
  from app_private.supplier_backorder_allocations a join public.orders o on o.id=a.order_id and o.tenant_id=p_owner where a.order_id=p_order and a.request_id=p_request);
end$$;
revoke all on function public.read_supplier_backorder_allocation(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_supplier_backorder_allocation(uuid,uuid,uuid) to authenticated;

do $$declare definition text:=pg_get_functiondef('public.read_client_purchase_workspace(uuid,uuid)'::regprocedure);
 marker text:=$m$'order_status',o.status,'payment_status',o.payment_status,$m$;
 replacement text:=$m$'order_status',o.status,'payment_status',o.payment_status,'backordered',exists(select 1 from app_private.supplier_backorders bo where bo.order_id=o.id and not exists(select 1 from app_private.supplier_backorder_allocations a where a.order_id=o.id)),$m$;
begin
 if strpos(definition,marker)=0 then raise exception 'backorder_purchase_reader_changed';end if;
 definition:=replace(definition,'FUNCTION public.read_client_purchase_workspace(','FUNCTION public.read_client_purchase_workspace_v2(');
 execute replace(definition,marker,replacement);
end$$;
revoke all on function public.read_client_purchase_workspace_v2(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_client_purchase_workspace_v2(uuid,uuid) to authenticated;
do $$declare definition text:=pg_get_functiondef('public.read_bulk_buyer_portal(text,uuid)'::regprocedure);
 marker text:=$m$orders.total_cents, orders.created_at$m$;
 replacement text:=$m$orders.total_cents, orders.created_at,
  (select bo.request_id from app_private.supplier_backorders bo where bo.order_id=orders.id) as backorder_request_id,
  exists(select 1 from app_private.supplier_backorders bo where bo.order_id=orders.id and not exists(select 1 from app_private.supplier_backorder_allocations a where a.order_id=orders.id)) as backordered$m$;
begin
 if strpos(definition,marker)=0 then raise exception 'backorder_buyer_order_reader_changed';end if;
 execute replace(definition,marker,replacement);
end$$;
commit;
