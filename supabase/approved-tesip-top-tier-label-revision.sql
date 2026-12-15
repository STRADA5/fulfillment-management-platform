-- Append-only, owner-approved Top Tier label revision. No prices, stock, orders or payments change.
do $tesip$
declare owner_id uuid;prior app_private.fulfillment_named_price_sheets;latest app_private.fulfillment_named_price_sheets;new_rows jsonb;entry jsonb;row_index integer;
 changes constant jsonb:='[{"source_code":"TI10","previous_name":"Tesamorelin 5 mg + Ipamorelin 5 mg","specification":"10 mg","name":"TESIP — Tesamorelin 5 mg + Ipamorelin 5 mg"},{"source_code":"TI13","previous_name":"Tesamorelin 10 mg + Ipamorelin 3 mg","specification":"13 mg","name":"TESIP — Tesamorelin 10 mg + Ipamorelin 3 mg"},{"source_code":"TI16","previous_name":"Tesamorelin 13 mg + Ipamorelin 3 mg","specification":"16 mg","name":"TESIP — Tesamorelin 13 mg + Ipamorelin 3 mg"},{"source_code":"TI30","previous_name":"Tesamorelin 20 mg + Ipamorelin 10 mg","specification":"30 mg","name":"TESIP — Tesamorelin 20 mg + Ipamorelin 10 mg"}]'::jsonb;
 approval constant text:='Owner-approved TESIP display names for Tesamorelin/Ipamorelin blends; exact ingredient amounts and all Top Tier prices preserved. December 1, 2026.';
begin
 if(select count(*)from public.tenants where slug='strada-vitality'and name='Strada Vitality'and deleted_at is null)<>1 then raise exception 'tesip_owner_unavailable';end if;
 select id into owner_id from public.tenants where slug='strada-vitality'and name='Strada Vitality'and deleted_at is null;
 if not pg_try_advisory_xact_lock(hashtextextended('named-price-sheet:'||owner_id::text||':top-tier',0))then raise exception 'named_price_revision_busy'using errcode='40001';end if;
 select * into prior from app_private.fulfillment_named_price_sheets where owner_tenant_id=owner_id and plan_key='top-tier'and version=2 for share;
 if prior.owner_tenant_id is null or md5(prior.rows::text)<>'489d4f6aad876dfd3a16fd5419cdfdcf' then raise exception 'tesip_label_predecessor_changed';end if;
 new_rows:=prior.rows;
 for entry in select value from jsonb_array_elements(changes)loop
  if(select count(*)from jsonb_array_elements(new_rows)r where r->>'source_code'=entry->>'source_code'and r->>'name'=entry->>'previous_name'and r->>'specification'=entry->>'specification')<>1 then raise exception 'tesip_label_identity_ambiguous';end if;
  select ordinality::integer-1 into row_index from jsonb_array_elements(new_rows)with ordinality r(value,ordinality)where value->>'source_code'=entry->>'source_code'and value->>'name'=entry->>'previous_name'and value->>'specification'=entry->>'specification';
  new_rows:=jsonb_set(new_rows,array[row_index::text,'name'],entry->'name',false);
 end loop;
 if(select jsonb_agg(r-'name'order by n)from jsonb_array_elements(new_rows)with ordinality x(r,n))is distinct from(select jsonb_agg(r-'name'order by n)from jsonb_array_elements(prior.rows)with ordinality x(r,n))then raise exception 'tesip_label_unexpected_amount_change';end if;
 if(select count(*)from jsonb_array_elements(new_rows)with ordinality a(r,n)join jsonb_array_elements(prior.rows)with ordinality b(s,n)using(n)where a.r is distinct from b.s)<>4 then raise exception 'tesip_label_unexpected_delta';end if;
 select * into latest from app_private.fulfillment_named_price_sheets where owner_tenant_id=owner_id and plan_key='top-tier'order by version desc limit 1 for share;
 if latest.version=3 and latest.rows=new_rows and latest.source_sha256='5d4965caabd3e780300125e66576cdb8a33eafcabfa0474ff40ade52bcf7d9f9'and latest.approval_reference=approval then return;end if;
 if latest.version<>2 or latest.rows is distinct from prior.rows then raise exception 'tesip_label_latest_changed';end if;
 insert into app_private.fulfillment_named_price_sheets(owner_tenant_id,plan_key,version,currency,rows,source_sha256,approval_reference)values(owner_id,'top-tier',3,prior.currency,new_rows,'5d4965caabd3e780300125e66576cdb8a33eafcabfa0474ff40ade52bcf7d9f9',approval);
end $tesip$;
