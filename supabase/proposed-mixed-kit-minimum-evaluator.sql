-- UNPROMOTED LOCAL PROPOSAL. Not part of the installed/pinned49-file package.
-- Pure partial evaluation only. No RPC, active policy, account grant or writes.
-- A future trusted caller MUST derive policy/context/catalog from authoritative
-- reviewed records and enforce all other commerce/stock rules in its transaction.
begin;
create function app_private.mixed_kit_version_valid(value jsonb)
returns boolean language sql immutable set search_path='' as $$
 select case when jsonb_typeof(value)='string' and value#>>'{}' ~ '^[1-9][0-9]{0,18}$'
  then (value#>>'{}')::numeric<=9223372036854775807 else false end
$$;
revoke all on function app_private.mixed_kit_version_valid(jsonb) from public,anon,authenticated,service_role;

create function app_private.mixed_kit_context_canonical(value jsonb)
returns jsonb language plpgsql immutable set search_path='' as $$
declare field text;result jsonb:=value;
begin
 if jsonb_typeof(value) is distinct from 'object' then return null;end if;
 if not(value ?& array['owner_tenant_id','account_id','source_location_id','account_version','source_version']) or
  value-array['owner_tenant_id','account_id','source_location_id','account_version','source_version']<>'{}'::jsonb then return null;end if;
 foreach field in array array['owner_tenant_id','account_id','source_location_id'] loop
  if jsonb_typeof(value->field) is distinct from 'string' or value->>field !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then return null;end if;
  result:=jsonb_set(result,array[field],to_jsonb(lower(value->>field)));
 end loop;
 foreach field in array array['account_version','source_version'] loop
  if value->field is distinct from '"0"'::jsonb and not app_private.mixed_kit_version_valid(value->field) then return null;end if;
 end loop;
 return result;
end $$;
revoke all on function app_private.mixed_kit_context_canonical(jsonb) from public,anon,authenticated,service_role;

create function app_private.evaluate_mixed_kit_minimum(p_policy jsonb,p_context jsonb,p_catalog jsonb,p_lines jsonb)
returns jsonb language plpgsql immutable set search_path='' as $$
declare base jsonb:='{"read_only":true,"order_ready":false}';policy jsonb:=p_policy;
 context jsonb;policy_context jsonb;entry jsonb;item jsonb;matched jsonb;field text;
 canonical_catalog jsonb:='[]';canonical_lines jsonb:='[]';evidence jsonb:='[]';seen uuid[]:='{}';
 total integer:=0;quantity_value numeric;
begin
 context:=app_private.mixed_kit_context_canonical(p_context);
 if jsonb_typeof(policy) is distinct from 'object' then return base||'{"status":"unavailable","reason":"policy_context"}'::jsonb;end if;
 policy_context:=app_private.mixed_kit_context_canonical(policy-array['policy_id','policy_version','kind','minimum_total_kits','additional_kit_increment','eligible_pack_sizes']);
 if context is null or policy_context is null or context<>policy_context or
  jsonb_typeof(policy->'policy_id') is distinct from 'string' or policy->>'policy_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' or
  not app_private.mixed_kit_version_valid(policy->'policy_version') or policy->'kind' is distinct from '"mixed_kit_minimum_v1"'::jsonb or
  policy->'minimum_total_kits' is distinct from '1'::jsonb or policy->'additional_kit_increment' is distinct from '1'::jsonb or
  policy->'eligible_pack_sizes' is distinct from '[6,10,12]'::jsonb then
  return base||'{"status":"unavailable","reason":"policy_context"}'::jsonb;end if;
 policy:=policy||policy_context||jsonb_build_object('policy_id',lower(policy->>'policy_id'));
 if jsonb_typeof(p_lines) is distinct from 'array' then return base||'{"status":"invalid_lines"}'::jsonb;end if;
 if jsonb_array_length(p_lines) not between 1 and 50 then return base||'{"status":"invalid_lines"}'::jsonb;end if;
 for entry in select value from jsonb_array_elements(p_lines) loop
  if jsonb_typeof(entry) is distinct from 'object' then return base||'{"status":"invalid_lines"}'::jsonb;end if;
  if not(entry ?& array['variant_id','batch_id','quantity']) or entry-array['variant_id','batch_id','quantity']<>'{}'::jsonb then return base||'{"status":"invalid_lines"}'::jsonb;end if;
  foreach field in array array['variant_id','batch_id'] loop
   if jsonb_typeof(entry->field) is distinct from 'string' or entry->>field !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then return base||'{"status":"invalid_lines"}'::jsonb;end if;
   entry:=jsonb_set(entry,array[field],to_jsonb(lower(entry->>field)));
  end loop;
  if jsonb_typeof(entry->'quantity') is distinct from 'number' then return base||'{"status":"invalid_lines"}'::jsonb;end if;
  quantity_value:=(entry->>'quantity')::numeric;
  if quantity_value not between 1 and 100000 or trunc(quantity_value)<>quantity_value or (entry->>'variant_id')::uuid=any(seen) then return base||'{"status":"invalid_lines"}'::jsonb;end if;
  seen:=array_append(seen,(entry->>'variant_id')::uuid);canonical_lines:=canonical_lines||jsonb_build_array(entry);
 end loop;
 if jsonb_typeof(p_catalog) is distinct from 'array' then return base||'{"status":"unavailable","reason":"catalog_context"}'::jsonb;end if;
 if jsonb_array_length(p_catalog)<>jsonb_array_length(canonical_lines) then return base||'{"status":"unavailable","reason":"catalog_context"}'::jsonb;end if;
 seen:='{}';
 for item in select value from jsonb_array_elements(p_catalog) loop
  if jsonb_typeof(item) is distinct from 'object' then return base||'{"status":"unavailable","reason":"catalog_context"}'::jsonb;end if;
  if not(item ?& array['owner_tenant_id','account_id','source_location_id','variant_id','batch_id','product_id','units_per_pack','pack_price_event_id']) or
   item-array['owner_tenant_id','account_id','source_location_id','variant_id','batch_id','product_id','units_per_pack','pack_price_event_id']<>'{}'::jsonb or
   not(item->'units_per_pack' in ('1'::jsonb,'6'::jsonb,'10'::jsonb,'12'::jsonb)) or item->'units_per_pack' is null then return base||'{"status":"unavailable","reason":"catalog_context"}'::jsonb;end if;
  foreach field in array array['owner_tenant_id','account_id','source_location_id','variant_id','batch_id','product_id','pack_price_event_id'] loop
   if jsonb_typeof(item->field) is distinct from 'string' or item->>field !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then return base||'{"status":"unavailable","reason":"catalog_context"}'::jsonb;end if;
   item:=jsonb_set(item,array[field],to_jsonb(lower(item->>field)));
  end loop;
  if (item->>'variant_id')::uuid=any(seen) then return base||'{"status":"unavailable","reason":"catalog_context"}'::jsonb;end if;
  seen:=array_append(seen,(item->>'variant_id')::uuid);canonical_catalog:=canonical_catalog||jsonb_build_array(item);
 end loop;
 for entry in select value from jsonb_array_elements(canonical_lines) loop
  select value into matched from jsonb_array_elements(canonical_catalog) where value->>'variant_id'=entry->>'variant_id' and value->>'batch_id'=entry->>'batch_id';
  if matched is null or matched->>'owner_tenant_id'<>context->>'owner_tenant_id' or matched->>'account_id'<>context->>'account_id' or matched->>'source_location_id'<>context->>'source_location_id' then
   return base||'{"status":"unavailable","reason":"catalog_context"}'::jsonb;end if;
  if matched->'units_per_pack'='1'::jsonb then return base||'{"status":"unsupported_package"}'::jsonb;end if;
  total:=total+(entry->>'quantity')::integer;
  evidence:=evidence||jsonb_build_array(entry||jsonb_build_object('product_id',matched->'product_id','units_per_pack',matched->'units_per_pack','pack_price_event_id',matched->'pack_price_event_id'));
 end loop;
 return base||jsonb_build_object('status',case when total>=1 then 'minimum_met' else 'below_minimum' end,'qualifying_kits',total,
  'minimum_total_kits',1,'additional_kits_needed',greatest(0,1-total),'evidence',jsonb_build_object('policy',policy,'context',context,'lines',evidence));
end $$;
revoke all on function app_private.evaluate_mixed_kit_minimum(jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;
commit;
