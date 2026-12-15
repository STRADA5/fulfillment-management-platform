-- Local calculation boundary. Public order/quote entry points must load this
-- result themselves; client totals, categories and exemption claims are not input.
begin;
create function app_private.calculate_inventory_item_tax(p_tenant uuid,p_region text,p_lines jsonb,p_discount integer) returns jsonb
language plpgsql set search_path='' as $$
declare tenant public.tenants;line jsonb;product uuid;settings jsonb;amount bigint;subtotal bigint:=0;taxable_gross bigint:=0;
 taxable bigint;tax bigint;total bigint;evidence jsonb:='[]'::jsonb;
begin
 if p_region is null or p_region!~'^[A-Z]{2}$' or p_lines is null or jsonb_typeof(p_lines)<>'array'
 or jsonb_array_length(p_lines) not between 1 and 100 or p_discount is null or p_discount not between 0 and 2000000000 then raise exception 'item_tax_input_invalid' using errcode='22023';end if;
 for line in select value from jsonb_array_elements(p_lines)loop
  if jsonb_typeof(line)<>'object' or not(line ?& array['product_id','line_total_cents']) or line-array['product_id','line_total_cents']<>'{}'::jsonb
  or jsonb_typeof(line->'product_id')<>'string' or line->>'product_id'!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  or jsonb_typeof(line->'line_total_cents')<>'number' or line->>'line_total_cents'!~'^(0|[1-9][0-9]{0,9})$' then raise exception 'item_tax_input_invalid' using errcode='22023';end if;
 end loop;
 -- Product locks serialize category/tax edits; no policy is silently switched
 -- partway through a mixed basket. Order by ID to avoid opposite-basket deadlocks.
 perform 1 from public.products where tenant_id=p_tenant and id in(select (v->>'product_id')::uuid from jsonb_array_elements(p_lines)v) order by id for share;
 select * into tenant from public.tenants where id=p_tenant and deleted_at is null for share;
 if tenant.id is null or not tenant.sales_tax_enabled or tenant.sales_tax_rate_millionths not between 1 and 1000000 then raise exception 'item_tax_collection_settings_required' using errcode='23514';end if;
 perform 1 from public.pos_tax_coverages where client_tenant_id=p_tenant and country_code='US' and region=p_region and status='active' for share;
 if not found then raise exception 'item_tax_collection_settings_required' using errcode='23514';end if;
 for line in select value from jsonb_array_elements(p_lines)loop
  product:=(line->>'product_id')::uuid;amount:=(line->>'line_total_cents')::bigint;
  if amount>2000000000 or subtotal+amount>2000000000 then raise exception 'item_tax_input_invalid' using errcode='22023';end if;
  settings:=app_private.inventory_item_settings(p_tenant,product);
  if settings is null then raise exception 'item_tax_product_unavailable' using errcode='42501';end if;
  if settings->>'tax_treatment' not in ('taxable','exempt') or (settings->>'tax_treatment'='exempt' and nullif(settings->>'exemption_reference','') is null) then raise exception 'item_tax_review_required' using errcode='23514';end if;
  subtotal:=subtotal+amount;
  if settings->>'tax_treatment'='taxable' then taxable_gross:=taxable_gross+amount;end if;
  evidence:=evidence||jsonb_build_array(jsonb_build_object('product_id',product,'line_total_cents',amount,'settings',settings));
 end loop;
 if p_discount>subtotal then raise exception 'item_tax_discount_invalid' using errcode='22023';end if;
 taxable:=taxable_gross-case when subtotal=0 then 0 else p_discount::bigint*taxable_gross/subtotal end;
 tax:=(taxable*tenant.sales_tax_rate_millionths::bigint+500000)/1000000;
 total:=subtotal-p_discount+tax;
 if total>2000000000 then raise exception 'item_tax_input_invalid' using errcode='22023';end if;
 return jsonb_build_object('subtotal_cents',subtotal,'discount_cents',p_discount,'taxable_amount_cents',taxable,
 'tax_rate_millionths',tenant.sales_tax_rate_millionths,'tax_cents',tax,'total_cents',total,'region',p_region,'policy_snapshot',evidence);
end$$;
revoke all on function app_private.calculate_inventory_item_tax(uuid,text,jsonb,integer) from public,anon,authenticated,service_role;

create table app_private.fulfillment_pos_item_tax_snapshots(
 quote_id uuid primary key references public.pos_quotes(id) on delete restrict,
 client_tenant_id uuid not null references public.tenants(id) on delete restrict,
 calculation jsonb not null check(jsonb_typeof(calculation)='object'),created_at timestamptz not null default clock_timestamp(),
 foreign key(quote_id,client_tenant_id) references public.pos_quotes(id,client_tenant_id) on delete restrict
);
alter table app_private.fulfillment_pos_item_tax_snapshots enable row level security;
revoke all on app_private.fulfillment_pos_item_tax_snapshots from public,anon,authenticated,service_role;
create trigger immutable_pos_item_tax_snapshot before update or delete on app_private.fulfillment_pos_item_tax_snapshots for each row execute function app_private.reject_fulfillment_immutable_change();

-- A concurrent repricing between the quote's pricing passes must fail rather
-- than leave the tax calculation and actual canonical line totals different.
create function app_private.assert_pos_item_tax_snapshot()returns trigger
language plpgsql security definer set search_path='' as $$declare quote public.pos_quotes;begin
 select * into quote from public.pos_quotes where id=new.quote_id and client_tenant_id=new.client_tenant_id;
 if quote.id is null or not(new.calculation ?& array['subtotal_cents','discount_cents','taxable_amount_cents','tax_rate_millionths','tax_cents','total_cents','policy_snapshot'])
 or jsonb_typeof(new.calculation->'policy_snapshot') is distinct from 'array'
 or (quote.subtotal_cents,quote.discount_cents,quote.taxable_amount_cents,quote.tax_rate_millionths,quote.tax_cents,quote.total_cents)
 is distinct from ((new.calculation->>'subtotal_cents')::integer,(new.calculation->>'discount_cents')::integer,
 (new.calculation->>'taxable_amount_cents')::integer,(new.calculation->>'tax_rate_millionths')::integer,
 (new.calculation->>'tax_cents')::integer,(new.calculation->>'total_cents')::integer)
 or exists(
  with actual as(select v.product_id,sum(l.line_total_cents) amount from public.pos_quote_lines l join public.product_variants v on v.id=l.variant_id and v.tenant_id=new.client_tenant_id where l.quote_id=new.quote_id group by v.product_id),
  expected as(select (x->>'product_id')::uuid product_id,sum((x->>'line_total_cents')::bigint) amount from jsonb_array_elements(new.calculation->'policy_snapshot')x group by (x->>'product_id')::uuid)
  select 1 from actual full join expected using(product_id) where actual.amount is distinct from expected.amount
 )then raise exception 'pos_item_tax_snapshot_mismatch' using errcode='23514';end if;
 return null;
end$$;
revoke all on function app_private.assert_pos_item_tax_snapshot() from public,anon,authenticated,service_role;
create constraint trigger exact_pos_item_tax_snapshot after insert on app_private.fulfillment_pos_item_tax_snapshots
deferrable initially deferred for each row execute function app_private.assert_pos_item_tax_snapshot();

-- Preserve historical quotes and existing uncategorized legacy connections.
-- Categorized goods must use the item-aware quote; the older API cannot bypass it.
create function app_private.guard_categorized_pos_quote_line()returns trigger
language plpgsql security definer set search_path='' as $$declare product public.products;scope uuid;begin
 select q.client_tenant_id into scope from public.pos_quotes q where q.id=new.quote_id;
 select p.* into product from public.products p join public.product_variants v on v.product_id=p.id and v.tenant_id=p.tenant_id where v.id=new.variant_id and p.tenant_id=scope for share of p;
 if exists(select 1 from public.product_categories c where c.id=product.category_id and c.tenant_id=scope and app_private.valid_inventory_category(c.slug))
 and not exists(select 1 from app_private.fulfillment_pos_item_tax_snapshots t where t.quote_id=new.quote_id and t.client_tenant_id=scope) then raise exception 'pos_item_tax_quote_required' using errcode='23514';end if;
 return new;
end$$;
revoke all on function app_private.guard_categorized_pos_quote_line() from public,anon,authenticated,service_role;
create trigger require_categorized_pos_tax before insert on public.pos_quote_lines for each row execute function app_private.guard_categorized_pos_quote_line();

do $quote_adapter$
declare definition text;old_text text;new_text text;begin
 -- Normalize source formatting only; keep the exact canonical pricing and authority checks.
 definition:=replace(pg_get_functiondef('public.pos_quote_v3(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid)'::regprocedure),E'\r\n',E'\n');
 definition:=replace(definition,'FUNCTION public.pos_quote_v3(','FUNCTION public.pos_quote_v4(');
 definition:=replace(definition,'''pos_quote_v3''','''pos_quote_v4''');
 old_text:='  taxable integer;';new_text:='  taxable integer; item_tax_input jsonb:=''[]''::jsonb; item_tax_result jsonb;';
 if position(old_text in definition)=0 then raise exception 'item_tax_quote_declaration_drift';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:='    subtotal := subtotal + priced_total;';
 new_text:=old_text||$new$
    item_tax_input:=item_tax_input||jsonb_build_array(jsonb_build_object('product_id',variant.product_id,'line_total_cents',priced_total));$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'item_tax_quote_pricing_drift';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$  taxable := subtotal - p_discount;
  tax := ((taxable::bigint * tenant.sales_tax_rate_millionths::bigint + 500000) / 1000000)::integer;
  total := taxable + tax;$old$;
 new_text:=$new$  item_tax_result:=app_private.calculate_inventory_item_tax(p_client,p_region,item_tax_input,p_discount);
  taxable:=(item_tax_result->>'taxable_amount_cents')::integer;
  tax:=(item_tax_result->>'tax_cents')::integer;
  total:=(item_tax_result->>'total_cents')::integer;$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'item_tax_quote_calculation_drift';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:='  ) returning * into quote;';
 new_text:=old_text||$new$
  insert into app_private.fulfillment_pos_item_tax_snapshots(quote_id,client_tenant_id,calculation)values(quote.id,p_client,item_tax_result);$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'item_tax_quote_snapshot_drift';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:='    tenant.sales_tax_rate_millionths, tax, total, p_customer,';
 new_text:='    (item_tax_result->>''tax_rate_millionths'')::integer, tax, total, p_customer,';
 if position(old_text in definition)=0 then raise exception 'item_tax_quote_rate_snapshot_drift';end if;
 execute replace(definition,old_text,new_text);
end $quote_adapter$;
revoke all on function public.pos_quote_v4(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.pos_quote_v4(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid) to authenticated;

commit;
