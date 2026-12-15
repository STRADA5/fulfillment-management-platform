-- Private exact-price evidence for the approved POS lane. No stock writes.
begin;
alter table public.pos_quotes add column selling_price_mode text check(selling_price_mode in('retail','tier_2','tier_3')),
 add column selling_price_book_id uuid references app_private.fulfillment_selling_price_books(id);
create table app_private.fulfillment_approved_pos_quotes(
 quote_id uuid primary key references public.pos_quotes(id) deferrable initially deferred,
 seller_tenant_id uuid not null references public.tenants(id),actor_user_id uuid not null references auth.users(id),
 request_id uuid not null,book_id uuid not null references app_private.fulfillment_selling_price_books(id),
 price_mode text not null check(price_mode in('retail','tier_2','tier_3')),
 expected_quote jsonb not null,line_prices jsonb not null,request_payload jsonb not null,created_at timestamptz not null default now(),
 unique(actor_user_id,request_id)
);
alter table app_private.fulfillment_approved_pos_quotes enable row level security;
revoke all on app_private.fulfillment_approved_pos_quotes from public,anon,authenticated,service_role;
create trigger protect_approved_pos_price_evidence before update or delete on app_private.fulfillment_approved_pos_quotes
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.assert_approved_pos_header(p_quote jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare proof app_private.fulfillment_approved_pos_quotes;entry record;binding app_private.fulfillment_selling_price_sellers;
 actor uuid;line jsonb;terms jsonb;
begin
 select * into proof from app_private.fulfillment_approved_pos_quotes where quote_id=(p_quote->>'id')::uuid;
 if proof.quote_id is null then raise exception 'approved_selling_price_required' using errcode='23514';end if;
 for entry in select key,value from jsonb_each(proof.expected_quote) loop
  if p_quote->entry.key is distinct from entry.value then raise exception 'approved_pos_price_evidence_mismatch' using errcode='23514';end if;
 end loop;
 if p_quote->>'status' in('cancelled','expired') then return;end if;
 actor:=app_private.require_selling_price_staff(proof.seller_tenant_id,true);
 if actor<>proof.actor_user_id then raise exception 'approved_pos_actor_changed' using errcode='42501';end if;
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=proof.seller_tenant_id and status='active';
 if binding.book_id is distinct from proof.book_id then raise exception 'approved_pos_prices_changed' using errcode='40001';end if;
 perform 1 from app_private.fulfillment_selling_price_variants l where l.seller_tenant_id=proof.seller_tenant_id
  and l.variant_id in(select (v->>'variant_id')::uuid from jsonb_array_elements(proof.line_prices)v) order by l.variant_id for share nowait;
 perform 1 from app_private.fulfillment_variant_packs p where p.variant_id in(select (v->>'variant_id')::uuid from jsonb_array_elements(proof.line_prices)v) order by p.variant_id for share nowait;
 perform 1 from public.product_variants v where v.id in(select (v->>'variant_id')::uuid from jsonb_array_elements(proof.line_prices)v) order by v.id for share nowait;
 for line in select value from jsonb_array_elements(proof.line_prices)loop
  terms:=app_private.approved_selling_variant_price(proof.seller_tenant_id,(line->>'variant_id')::uuid,proof.price_mode);
  if terms is null or terms->'unit_price_cents' is distinct from line->'unit_price_cents' or
   terms->'link_version' is distinct from line->'link_version' or terms->'pack_count' is distinct from line->'pack_count' then
   raise exception 'approved_pos_prices_changed' using errcode='40001';end if;
 end loop;
 if p_quote->>'status'='consumed' and exists(
  select 1 from public.pos_quote_lines l join public.batches b on b.id=l.batch_id
  join public.product_variants v on v.id=l.variant_id join public.products p on p.id=v.product_id
  where l.quote_id=proof.quote_id and (b.tenant_id<>proof.seller_tenant_id or v.tenant_id<>proof.seller_tenant_id or p.tenant_id<>proof.seller_tenant_id
    or b.deleted_at is not null or v.deleted_at is not null or p.deleted_at is not null or v.status<>'active' or p.status<>'active'
    or (b.expires_at is not null and b.expires_at<=now()) or not app_private.buyer_catalog_repack_lot_visible(b.id))
 ) then raise exception 'approved_pos_stock_changed' using errcode='40001';end if;
end$$;
revoke all on function app_private.assert_approved_pos_header(jsonb) from public,anon,authenticated,service_role;

create function app_private.assert_approved_pos_lines() returns trigger
language plpgsql security definer set search_path='' as $$
declare proof app_private.fulfillment_approved_pos_quotes;expected jsonb;actual jsonb;
begin
 select * into proof from app_private.fulfillment_approved_pos_quotes where quote_id=new.quote_id;
 if proof.quote_id is null then return null;end if;
 select jsonb_agg(value-array['link_version','pack_count'] order by value->>'variant_id') into expected from jsonb_array_elements(proof.line_prices);
 if exists(select 1 from public.pos_quote_lines l where l.quote_id=proof.quote_id group by l.variant_id having count(distinct l.unit_price_cents)<>1) then
  raise exception 'approved_pos_price_lines_mismatch' using errcode='23514';end if;
 select jsonb_agg(jsonb_build_object('variant_id',r.variant_id,'quantity',r.quantity,'unit_price_cents',r.unit_price,'line_total_cents',r.total) order by r.variant_id::text)
 into actual from(select l.variant_id,sum(l.quantity)::bigint quantity,min(l.unit_price_cents) unit_price,sum(l.line_total_cents)::bigint total
  from public.pos_quote_lines l where l.quote_id=proof.quote_id group by l.variant_id) r;
 if actual is distinct from expected then raise exception 'approved_pos_price_lines_mismatch' using errcode='23514';end if;
 return null;
end$$;
revoke all on function app_private.assert_approved_pos_lines() from public,anon,authenticated,service_role;
create constraint trigger assert_approved_pos_price_lines after insert on app_private.fulfillment_approved_pos_quotes
 deferrable initially deferred for each row execute function app_private.assert_approved_pos_lines();
create constraint trigger assert_appended_approved_pos_price_lines after insert on public.pos_quote_lines
 deferrable initially deferred for each row execute function app_private.assert_approved_pos_lines();

-- The legacy organization trigger fires only at INSERT. Payment consumption
-- updates the quote, so approved quotes need their own revalidation there.
create trigger recheck_approved_pos_prices before update on public.pos_quotes
 for each row when(old.selling_price_mode is not null or new.selling_price_mode is not null)
 execute function app_private.enforce_pos_organization_pricing();

create function app_private.protect_approved_pos_lines() returns trigger
language plpgsql security definer set search_path='' as $$begin
 if exists(select 1 from app_private.fulfillment_approved_pos_quotes where quote_id=old.quote_id) then
  raise exception 'approved_pos_price_lines_immutable' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end$$;
revoke all on function app_private.protect_approved_pos_lines() from public,anon,authenticated,service_role;
create trigger protect_approved_pos_price_lines before update or delete on public.pos_quote_lines
 for each row execute function app_private.protect_approved_pos_lines();

create function public.read_approved_pos_quote_receipt(p_seller uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_selling_price_staff(p_seller,false);result jsonb;
begin
 select jsonb_build_object('quote_id',q.id,'seller_tenant_id',q.client_tenant_id,'actor_user_id',q.actor_user_id,
  'request_id',q.request_id,'version',q.version,'status',q.status,'expires_at',q.expires_at,'currency',q.currency,
  'price_mode',e.price_mode,'book_id',e.book_id,'request_input',e.request_payload,'subtotal_cents',q.subtotal_cents,'tax_cents',q.tax_cents,'total_cents',q.total_cents)
 into result from public.pos_quotes q join app_private.fulfillment_approved_pos_quotes e on e.quote_id=q.id
 where q.client_tenant_id=p_seller and q.actor_user_id=actor and q.request_id=p_request;
 return result;
end$$;
revoke all on function public.read_approved_pos_quote_receipt(uuid,uuid) from public,anon,service_role;
grant execute on function public.read_approved_pos_quote_receipt(uuid,uuid) to authenticated;

create function public.read_pos_seller_workspace_approved(p_client uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare workspace jsonb;begin
 workspace:=public.read_pos_seller_workspace_v2(p_client);
 return workspace||jsonb_build_object('approved_prices',public.read_approved_pos_prices(p_client),'quotes',
  coalesce((select jsonb_agg(row.value||jsonb_build_object('selling_price_mode',q.selling_price_mode))
   from jsonb_array_elements(workspace->'quotes')row(value) join public.pos_quotes q on q.id=(row.value->>'id')::uuid
    and q.client_tenant_id=p_client),'[]'::jsonb));
end$$;
revoke all on function public.read_pos_seller_workspace_approved(uuid) from public,anon,service_role;
grant execute on function public.read_pos_seller_workspace_approved(uuid) to authenticated;
commit;
