-- Owner-approved Top Tier revision: TI16 and RET60 only. Append-only.
-- Preserve all other prices, historical sheets, quotes, invoices and stock.
do $approved_blends$
declare owner_id uuid;supplier_id uuid; prior app_private.fulfillment_named_price_sheets;
 current_sheet app_private.fulfillment_named_price_sheets; new_rows jsonb; entry jsonb; row_index integer;
 changes constant jsonb := '[{"source_code":"TI16","specification":"16 mg","prices":{"single":5380,"six":32280,"ten":53800,"twelve":59180}},{"source_code":"RET60","specification":"60 mg","prices":{"single":3100,"six":18600,"ten":31000,"twelve":34100}}]'::jsonb;
 approval constant text := 'Owner approved 100 percent markup (actual purchase cost times two) for TI16 and RET60 only on Top Tier; twelve vials bill eleven. Confirmed December 1, 2026.';
begin
 if (select count(*) from public.tenants where slug='strada-vitality' and name='Strada Vitality' and deleted_at is null)<>1 then raise exception 'blend_revision_owner_missing';end if;
 select id into owner_id from public.tenants where slug='strada-vitality' and name='Strada Vitality' and deleted_at is null;
 if not pg_try_advisory_xact_lock(hashtextextended('named-price-sheet:'||owner_id::text||':top-tier',0)) then raise exception 'named_price_revision_busy' using errcode='40001';end if;
 select * into current_sheet from app_private.fulfillment_named_price_sheets where owner_tenant_id=owner_id and plan_key='top-tier' order by version desc limit 1 for share;
 select * into prior from app_private.fulfillment_named_price_sheets where owner_tenant_id=owner_id and plan_key='top-tier' and version=1 for share;
 if prior.owner_tenant_id is null or md5(prior.rows::text)<>'2dbae91c5e0669a9884d8f280cca53dd' then raise exception 'blend_revision_predecessor_changed';end if;
 new_rows:=prior.rows;
 for entry in select value from jsonb_array_elements(changes) loop
  if (select count(*) from jsonb_array_elements(new_rows) r where r->>'source_code'=entry->>'source_code' and r->>'specification'=entry->>'specification' and coalesce(r->>'catalog_status','active')='active')<>1 then raise exception 'blend_revision_identity_ambiguous';end if;
  select ordinality::integer-1 into row_index from jsonb_array_elements(new_rows) with ordinality r(value,ordinality) where value->>'source_code'=entry->>'source_code' and value->>'specification'=entry->>'specification';
  new_rows:=jsonb_set(new_rows,array[row_index::text,'prices'],entry->'prices',false);
 end loop;
 if current_sheet.version=2 and current_sheet.source_sha256='f327ee1efba3f4d4271ca0b0022c23cc1daca1547fc1434299f34f9015445a96' and current_sheet.approval_reference=approval and current_sheet.rows=new_rows then return;end if;
 if current_sheet.version<>1 or current_sheet.rows is distinct from prior.rows then raise exception 'blend_revision_latest_changed';end if;
 if (select count(*) from public.tenants where slug='strada-fulfillment' and deleted_at is null)<>1 then raise exception 'blend_revision_supplier_missing';end if;
 select id into supplier_id from public.tenants where slug='strada-fulfillment' and deleted_at is null;
 perform 1 from app_private.fulfillment_company_cost_profiles where seller_tenant_id=supplier_id and wholesale_index=115 and cost_cents=26900 for share;
 if not found then raise exception 'blend_revision_ti16_cost_changed';end if;
 perform 1 from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books b on b.id=s.book_id where s.seller_tenant_id=supplier_id and b.retail_rows->114->>'source_code'='RET60' and b.cost_references->114->>'actual_cost_ten_cents'='15500' for share of s,b;
 if not found then raise exception 'blend_revision_ret60_cost_changed';end if;
 if jsonb_array_length(new_rows)<>jsonb_array_length(prior.rows) or
 (select count(*) from jsonb_array_elements(new_rows) with ordinality n(value,idx) join jsonb_array_elements(prior.rows) with ordinality p(value,idx) using(idx) where n.value is distinct from p.value)<>2 then raise exception 'blend_revision_unexpected_delta';end if;
 insert into app_private.fulfillment_named_price_sheets(owner_tenant_id,plan_key,version,currency,rows,source_sha256,approval_reference)
 values(owner_id,'top-tier',prior.version+1,prior.currency,new_rows,'f327ee1efba3f4d4271ca0b0022c23cc1daca1547fc1434299f34f9015445a96',approval);
end $approved_blends$;
