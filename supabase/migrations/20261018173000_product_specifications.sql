-- LOCAL ONLY. Separate exact hosted authorization, compatibility and recovery
-- review are required. New drafts only; no backfill, publication or stock write.
begin;

create function app_private.valid_fulfillment_product_specification(p_value jsonb)
returns boolean language plpgsql immutable set search_path='' as $fn$
declare specification_text text; reference_text text;
begin
 if jsonb_typeof(p_value) is distinct from 'object' or not(p_value ? 'text') or
  p_value-array['text','source_reference']<>'{}'::jsonb or
  jsonb_typeof(p_value->'text') is distinct from 'string' then return false; end if;
 specification_text:=p_value->>'text';
 if char_length(specification_text) not between 2 and 4000 or
  specification_text !~ E'[^ \\t\\r\\n]' or
  regexp_replace(specification_text,E'[\\t\\r\\n]','','g') ~ '[[:cntrl:]]' then return false; end if;
 if p_value ? 'source_reference' then
  if jsonb_typeof(p_value->'source_reference') is distinct from 'string' then return false;end if;
  reference_text:=p_value->>'source_reference';
  if char_length(reference_text) not between 1 and 160 or reference_text<>btrim(reference_text) or
   reference_text ~ '[[:cntrl:]]' then return false;end if;
 end if;
 return true;
end $fn$;
revoke all on function app_private.valid_fulfillment_product_specification(jsonb) from public,anon,authenticated,service_role;

create table app_private.fulfillment_product_specifications (
 product_id uuid primary key references app_private.fulfillment_product_families(product_id) on delete restrict,
 tenant_id uuid not null references public.tenants(id) on delete restrict,
 actor_user_id uuid not null references auth.users(id) on delete restrict,
 request_id uuid not null,
 specification jsonb not null check(app_private.valid_fulfillment_product_specification(specification)),
 created_at timestamptz not null default now(),
 foreign key(product_id,tenant_id) references public.products(id,tenant_id) on delete restrict,
 unique(actor_user_id,request_id)
);
alter table app_private.fulfillment_product_specifications enable row level security;
revoke all on app_private.fulfillment_product_specifications from public,anon,authenticated,service_role;
create trigger protect_fulfillment_product_specifications before update or delete
 on app_private.fulfillment_product_specifications for each row execute function app_private.reject_fulfillment_immutable_change();

-- Preserve the ABI, actor/capability guard, original request namespace, complete
-- payload binding and existing draft/event/receipt transaction. No wrapper RPC
-- can strip the specification before checking the idempotency payload.
do $adapters$
declare target record; definition text; occurrences integer;
begin
 for target in select * from (values
 ('public.create_fulfillment_product_draft(uuid,jsonb,uuid)',
 $old1$p_data-array['name','slug','family_code','classification','requires_age_gate','compliance_summary','packs'] <> '{}'::jsonb$old1$,
 $new1$p_data-array['name','slug','family_code','classification','requires_age_gate','compliance_summary','packs','specification'] <> '{}'::jsonb$new1$),
 ('public.create_fulfillment_product_draft(uuid,jsonb,uuid)',
 $old2$  product_name:=btrim(p_data->>'name'); product_slug:=p_data->>'slug';$old2$,
 $new2$  if p_data ? 'specification' and not app_private.valid_fulfillment_product_specification(p_data->'specification') then
    raise exception 'fulfillment_product_input_invalid' using errcode='22023';
  end if;
  product_name:=btrim(p_data->>'name'); product_slug:=p_data->>'slug';$new2$),
 ('public.create_fulfillment_product_draft(uuid,jsonb,uuid)',
 $old5$  if previous is not null then return previous||jsonb_build_object('replayed',true); end if;$old5$,
 $new5$  perform app_private.require_fulfillment_catalog_writer(p_tenant);
  if previous is not null then return previous||jsonb_build_object('replayed',true); end if;$new5$),
 ('public.create_fulfillment_product_draft(uuid,jsonb,uuid)',
 $old6$  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text||':product-family:'||family,0));$old6$,
 $new6$  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text||':product-family:'||family,0));
  perform app_private.require_fulfillment_catalog_writer(p_tenant);$new6$),
 ('public.create_fulfillment_product_draft(uuid,jsonb,uuid)',
 $old3$  result:=jsonb_build_object('product_id',product_id,'family_code',family,'status','draft','variants',variants,'replayed',false);$old3$,
 $new3$  if p_data ? 'specification' then
    insert into app_private.fulfillment_product_specifications(product_id,tenant_id,actor_user_id,request_id,specification)
      values(product_id,p_tenant,actor,p_request,p_data->'specification');
  end if;
  result:=jsonb_build_object('product_id',product_id,'family_code',family,'status','draft','variants',variants,'replayed',false)||
    case when p_data ? 'specification' then jsonb_build_object('specification',p_data->'specification') else '{}'::jsonb end;$new3$),
 ('public.read_fulfillment_product_setup(uuid,integer)',
 $old4$        where vp.product_id=p.id and v.deleted_at is null)) as data$old4$,
 $new4$        where vp.product_id=p.id and v.deleted_at is null))||
      coalesce((select jsonb_build_object('specification',s.specification)
        from app_private.fulfillment_product_specifications s where s.product_id=p.id and s.tenant_id=p_tenant),'{}'::jsonb) as data$new4$)
 ) as edits(signature,old_text,new_text) loop
  definition:=pg_get_functiondef(target.signature::regprocedure);
  occurrences:=(length(definition)-length(replace(definition,target.old_text,'')))/length(target.old_text);
  if occurrences<>1 then raise exception 'product_specification_source_drift: %',target.signature;end if;
  execute replace(definition,target.old_text,target.new_text);
 end loop;
end $adapters$;
commit;
