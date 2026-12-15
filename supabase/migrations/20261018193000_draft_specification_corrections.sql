-- LOCAL ONLY. Exact hosted installation/backup/ACL authorization is separate.
-- Documentation corrections before first publication; never change SKU identity,
-- physical contents, pricing, stock, classification or historical source/orders.
begin;
create table app_private.fulfillment_specification_corrections (
 id uuid primary key,owner_tenant_id uuid not null references public.tenants(id),
 product_id uuid not null references app_private.fulfillment_product_families(product_id),
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,
 revision_number integer not null check(revision_number between 1 and 2147483647),
 previous_revision_id uuid references app_private.fulfillment_specification_corrections(id),
 before_snapshot jsonb not null check(jsonb_typeof(before_snapshot)='object'),
 specification jsonb not null check(app_private.valid_fulfillment_product_specification(specification)),
 review jsonb not null check(jsonb_typeof(review)='object'),
 audit_id uuid not null unique references public.fulfillment_access_audit(id),
 result jsonb not null check(jsonb_typeof(result)='object'),created_at timestamptz not null,
 foreign key(product_id,owner_tenant_id) references public.products(id,tenant_id),
 unique(product_id,revision_number),unique(actor_user_id,request_id),
 check((revision_number=1)=(previous_revision_id is null))
);
alter table app_private.fulfillment_specification_corrections enable row level security;
revoke all on app_private.fulfillment_specification_corrections from public,anon,authenticated,service_role;
create trigger protect_fulfillment_specification_corrections before update or delete
 on app_private.fulfillment_specification_corrections for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.current_product_specification(p_owner uuid,p_product uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_build_object('version',c.revision_number,'revision_id',c.id,'specification',c.specification)
  from app_private.fulfillment_specification_corrections c where c.owner_tenant_id=p_owner and c.product_id=p_product
  order by c.revision_number desc limit 1),jsonb_build_object('version',0,'revision_id',null,'specification',
   (select s.specification from app_private.fulfillment_product_specifications s where s.tenant_id=p_owner and s.product_id=p_product)))
$$;
revoke all on function app_private.current_product_specification(uuid,uuid) from public,anon,authenticated,service_role;
create function app_private.effective_product_specification_fields(p_owner uuid,p_product uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select case when s->'specification'='null'::jsonb then '{}'::jsonb else
  jsonb_build_object('specification',s->'specification')||case when s->'revision_id'='null'::jsonb then '{}'::jsonb
   else jsonb_build_object('specification_revision_id',s->'revision_id') end end
 from (select app_private.current_product_specification(p_owner,p_product) s) source
$$;
revoke all on function app_private.effective_product_specification_fields(uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.draft_specification_snapshot(p_owner uuid,p_product uuid,p_write boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare product public.products;family app_private.fulfillment_product_families;state jsonb;
begin
 perform app_private.require_fulfillment_catalog_writer(p_owner);
 if p_write then select * into product from public.products where id=p_product and tenant_id=p_owner for update nowait;
 else select * into product from public.products where id=p_product and tenant_id=p_owner for share nowait;end if;
 select * into family from app_private.fulfillment_product_families where product_id=p_product and tenant_id=p_owner;
 if product.id is null or family.product_id is null or product.deleted_at is not null or product.status<>'draft' or product.public_visible or
  exists(select 1 from app_private.fulfillment_product_publication_events where product_id=p_product) or
  exists(select 1 from public.bulk_buyer_catalog where variant_id in(select id from public.product_variants where product_id=p_product)) then
  raise exception 'fulfillment_specification_unpublished_draft_required' using errcode='23514';end if;
 state:=app_private.current_product_specification(p_owner,p_product);
 perform app_private.require_fulfillment_catalog_writer(p_owner);
 return jsonb_build_object('owner_tenant_id',p_owner,'product_id',p_product,'name',product.name,'family_code',family.family_code,
  'product_updated_at',to_char(product.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))||state;
exception when lock_not_available then raise exception 'fulfillment_specification_busy' using errcode='40001';
end $$;
revoke all on function app_private.draft_specification_snapshot(uuid,uuid,boolean) from public,anon,authenticated,service_role;
create function public.read_fulfillment_draft_specification(p_owner uuid,p_product uuid)
returns jsonb language sql security definer set search_path='' as $$select app_private.draft_specification_snapshot(p_owner,p_product,false)$$;
revoke all on function public.read_fulfillment_draft_specification(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_draft_specification(uuid,uuid) to authenticated;

create function public.correct_fulfillment_draft_specification(p_owner uuid,p_product uuid,p_snapshot jsonb,p_specification jsonb,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_catalog_writer(p_owner);payload jsonb;replay jsonb;current_snapshot jsonb;
 revision_id uuid:=gen_random_uuid();version integer;audit_id uuid;recorded timestamptz:=clock_timestamp();result jsonb;
begin
 if jsonb_typeof(p_snapshot) is distinct from 'object' or not app_private.valid_fulfillment_product_specification(p_specification) or
  jsonb_typeof(p_review) is distinct from 'object' or not(p_review ?& array['reference','reason','identity_unchanged','complete_checked']) or
  p_review-array['reference','reason','identity_unchanged','complete_checked']<>'{}'::jsonb or
  jsonb_typeof(p_review->'reference') is distinct from 'string' or length(btrim(p_review->>'reference')) not between 1 and 120 or
  p_review->>'reference'<>btrim(p_review->>'reference') or p_review->>'reference' ~ '[[:cntrl:]]' or
  jsonb_typeof(p_review->'reason') is distinct from 'string' or length(btrim(p_review->>'reason')) not between 1 and 2000 or
  p_review->>'reason'<>btrim(p_review->>'reason') or p_review->'identity_unchanged' is distinct from 'true'::jsonb or
  p_review->'complete_checked' is distinct from 'true'::jsonb then
  raise exception 'fulfillment_specification_correction_review_required' using errcode='22023';end if;
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'product_id',p_product,'snapshot',p_snapshot,'specification',p_specification,'review',p_review);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'correct_draft_specification',payload);
 perform app_private.require_fulfillment_catalog_writer(p_owner);
 if replay is not null then return replay||jsonb_build_object('replayed',true);end if;
 current_snapshot:=app_private.draft_specification_snapshot(p_owner,p_product,true);
 if current_snapshot is distinct from p_snapshot then raise exception 'fulfillment_specification_changed' using errcode='40001';end if;
 if p_specification=current_snapshot->'specification' then raise exception 'fulfillment_specification_no_change' using errcode='22023';end if;
 if (current_snapshot->>'version')::integer=2147483647 then raise exception 'fulfillment_specification_version_limit' using errcode='23514';end if;
 version:=(current_snapshot->>'version')::integer+1;
 insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id,metadata,created_at)
  values(p_owner,actor,'draft_specification_corrected',revision_id,payload,recorded) returning id into audit_id;
 result:=jsonb_build_object('status','draft_specification_corrected','owner_tenant_id',p_owner,'product_id',p_product,'revision_id',revision_id,
  'revision_number',version,'previous_revision_id',current_snapshot->'revision_id','actor_user_id',actor,'request_id',p_request,'audit_id',audit_id,
  'recorded_at',to_char(recorded at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'before_snapshot',current_snapshot,'specification',p_specification,
  'review',p_review,'inventory_changed',false,'publication_changed',false,'pricing_changed',false,'replayed',false);
 insert into app_private.fulfillment_specification_corrections(id,owner_tenant_id,product_id,actor_user_id,request_id,revision_number,
  previous_revision_id,before_snapshot,specification,review,audit_id,result,created_at)
  values(revision_id,p_owner,p_product,actor,p_request,version,(current_snapshot->>'revision_id')::uuid,current_snapshot,p_specification,p_review,audit_id,result,recorded);
 perform app_private.require_fulfillment_catalog_writer(p_owner);
 return app_private.finish_fulfillment_access_request(actor,p_request,'correct_draft_specification',payload,result);
end $$;
revoke all on function public.correct_fulfillment_draft_specification(uuid,uuid,jsonb,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.correct_fulfillment_draft_specification(uuid,uuid,jsonb,jsonb,jsonb,uuid) to authenticated;

create function public.read_fulfillment_specification_correction(p_owner uuid,p_product uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_catalog_writer(p_owner);event jsonb;
begin
 if p_product is null or p_request is null then raise exception 'fulfillment_specification_lookup_invalid' using errcode='22023';end if;
 select to_jsonb(c)||jsonb_build_object('created_at',to_char(c.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) into event from app_private.fulfillment_specification_corrections c
  where c.owner_tenant_id=p_owner and c.product_id=p_product and c.request_id=p_request and c.actor_user_id=actor;
 perform app_private.require_fulfillment_catalog_writer(p_owner);
 return jsonb_build_object('owner_tenant_id',p_owner,'product_id',p_product,'actor_user_id',actor,'request_id',p_request,'read_only',true,'event',event);
end $$;
revoke all on function public.read_fulfillment_specification_correction(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_specification_correction(uuid,uuid,uuid) to authenticated;

create function app_private.check_specification_correction_binding()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior app_private.fulfillment_specification_corrections;expected_source jsonb;expected_payload jsonb;
begin
 if new.revision_number=1 then
  select specification into expected_source from app_private.fulfillment_product_specifications where product_id=new.product_id and tenant_id=new.owner_tenant_id;
 else
  select * into prior from app_private.fulfillment_specification_corrections where id=new.previous_revision_id
   and product_id=new.product_id and owner_tenant_id=new.owner_tenant_id and revision_number=new.revision_number-1;
  if prior.id is null then raise exception 'fulfillment_specification_chain_required' using errcode='23514';end if;
  expected_source:=prior.specification;
 end if;
 expected_payload:=jsonb_build_object('owner_tenant_id',new.owner_tenant_id,'product_id',new.product_id,'snapshot',new.before_snapshot,'specification',new.specification,'review',new.review);
 if new.review->'identity_unchanged' is distinct from 'true'::jsonb or new.review->'complete_checked' is distinct from 'true'::jsonb or
  not(new.review ?& array['reference','reason','identity_unchanged','complete_checked']) or
  new.review-array['reference','reason','identity_unchanged','complete_checked']<>'{}'::jsonb or
  jsonb_typeof(new.review->'reference') is distinct from 'string' or length(btrim(new.review->>'reference')) not between 1 and 120 or
  new.review->>'reference'<>btrim(new.review->>'reference') or new.review->>'reference' ~ '[[:cntrl:]]' or
  jsonb_typeof(new.review->'reason') is distinct from 'string' or length(btrim(new.review->>'reason')) not between 1 and 2000 or new.review->>'reason'<>btrim(new.review->>'reason') or
  new.before_snapshot->'specification' is distinct from coalesce(expected_source,'null'::jsonb) or
  new.before_snapshot->'revision_id' is distinct from coalesce(to_jsonb(new.previous_revision_id),'null'::jsonb) or
  new.before_snapshot->'version' is distinct from to_jsonb(new.revision_number-1) or
  new.before_snapshot->>'owner_tenant_id' is distinct from new.owner_tenant_id::text or new.before_snapshot->>'product_id' is distinct from new.product_id::text or
  not exists(select 1 from public.fulfillment_access_request_receipts r where r.actor_user_id=new.actor_user_id and r.request_id=new.request_id
   and r.action='correct_draft_specification' and r.payload=expected_payload and r.result=new.result) or
  not exists(select 1 from public.fulfillment_access_audit a where a.id=new.audit_id and a.client_tenant_id=new.owner_tenant_id
   and a.provider_id is null and a.actor_user_id=new.actor_user_id and a.action='draft_specification_corrected'
   and a.subject_id=new.id and a.metadata=expected_payload and a.created_at=new.created_at) or
  new.result is distinct from jsonb_build_object('status','draft_specification_corrected','owner_tenant_id',new.owner_tenant_id,'product_id',new.product_id,
   'revision_id',new.id,'revision_number',new.revision_number,'previous_revision_id',new.previous_revision_id,'actor_user_id',new.actor_user_id,
   'request_id',new.request_id,'audit_id',new.audit_id,'recorded_at',to_char(new.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   'before_snapshot',new.before_snapshot,'specification',new.specification,'review',new.review,'inventory_changed',false,'publication_changed',false,'pricing_changed',false,'replayed',false) then
  raise exception 'fulfillment_specification_correction_binding_required' using errcode='23514';end if;
 return null;
end $$;
revoke all on function app_private.check_specification_correction_binding() from public,anon,authenticated,service_role;
create constraint trigger specification_correction_binding after insert on app_private.fulfillment_specification_corrections
 deferrable initially deferred for each row execute function app_private.check_specification_correction_binding();
create function app_private.protect_specification_correction_proof()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='fulfillment_access_audit' then
  if exists(select 1 from app_private.fulfillment_specification_corrections where audit_id=old.id) then
   raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 else
  if old.action='correct_draft_specification' then raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function app_private.protect_specification_correction_proof() from public,anon,authenticated,service_role;
create trigger protect_specification_correction_audit before update or delete on public.fulfillment_access_audit
 for each row execute function app_private.protect_specification_correction_proof();
create trigger protect_specification_correction_receipt before update or delete on public.fulfillment_access_request_receipts
 for each row execute function app_private.protect_specification_correction_proof();

-- The original source remains immutable. Only the latest unpublished correction
-- is available for a new initial publication review; version ID defeats ABA.
do $adapters$
declare target record;definition text;occurrences integer;
begin
 for target in select * from (values
 ('app_private.product_publication_snapshot(uuid,uuid,boolean)',
 $old1$coalesce((select jsonb_build_object('specification',s.specification) from app_private.fulfillment_product_specifications s
    where s.product_id=p_product and s.tenant_id=p_owner),'{}'::jsonb)$old1$,
 $new1$app_private.effective_product_specification_fields(p_owner,p_product)$new1$),
 ('app_private.check_product_publication_binding()',
 $old2$not exists(select 1 from app_private.fulfillment_product_specifications s where s.product_id=new.product_id
    and s.tenant_id=new.owner_tenant_id and s.specification=new.snapshot->'specification')$old2$,
 $new2$(app_private.effective_product_specification_fields(new.owner_tenant_id,new.product_id)->'specification' is distinct from new.snapshot->'specification' or
    app_private.effective_product_specification_fields(new.owner_tenant_id,new.product_id)->'specification_revision_id' is distinct from new.snapshot->'specification_revision_id')$new2$),
 ('app_private.check_product_publication_binding()',
 $old3$elsif new.review ?| array['specification_checked','specification_visibility'] or new.result ? 'specification_visibility' then$old3$,
 $new3$elsif new.snapshot ? 'specification_revision_id' or new.review ?| array['specification_checked','specification_visibility'] or new.result ? 'specification_visibility' then$new3$)
 ) as edits(signature,old_text,new_text) loop
  definition:=pg_get_functiondef(target.signature::regprocedure);
  occurrences:=(length(definition)-length(replace(definition,target.old_text,'')))/length(target.old_text);
  if occurrences<>1 then raise exception 'draft_correction_source_drift: %',target.signature;end if;
  execute replace(definition,target.old_text,target.new_text);
 end loop;
end $adapters$;
create or replace function app_private.customer_product_specification_fields(p_owner uuid,p_variant uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_build_object('customer_specification',jsonb_build_object('text',source.fields->'specification'->>'text','publication_event_id',e.id))
  from public.product_variants v
  cross join lateral(select app_private.effective_product_specification_fields(p_owner,v.product_id) fields) source
  join app_private.fulfillment_product_publication_events e on e.product_id=v.product_id and e.owner_tenant_id=v.tenant_id
  where v.id=p_variant and v.tenant_id=p_owner and source.fields ? 'specification'
   and e.snapshot->'specification'=source.fields->'specification'
   and e.snapshot->'specification_revision_id' is not distinct from source.fields->'specification_revision_id'
   and e.review->'specification_checked'='true'::jsonb and e.review->>'specification_visibility'='customer'
   and e.result->>'specification_visibility'='customer' and e.result->'snapshot'=e.snapshot),'{}'::jsonb)
$$;
revoke all on function app_private.customer_product_specification_fields(uuid,uuid) from public,anon,authenticated,service_role;
commit;
