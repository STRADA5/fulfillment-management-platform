-- Authenticated company catalog revisions. Never rewrite a prior book or invoice.
-- Removed rows retain their array positions, prices, links and history; future offers reject them.
begin;
do $guards$
declare definition text;anchor text;
begin
 definition:=pg_get_functiondef('app_private.approved_selling_variant_price(uuid,uuid,text)'::regprocedure);
 anchor:=' if source is null then return null;end if;';
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'catalog_price_guard_source_changed';end if;
 execute replace(definition,anchor,anchor||E'\n if source->>''catalog_status''=''removed'' then return null;end if;');
 definition:=pg_get_functiondef('public.read_my_supplier_price_sheet(uuid,uuid)'::regprocedure);
 anchor:='from jsonb_array_elements(case when assignment.price_mode=''retail'' then book.retail_rows else book.wholesale_rows end) row)';
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'catalog_supplier_guard_source_changed';end if;
 execute replace(definition,anchor,replace(anchor,' row)',' row where coalesce(row->>''catalog_status'',''active'')<>''removed'')'));
end $guards$;
create function app_private.require_company_catalog_manager(p_seller uuid,p_lock boolean default false) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_price_manager(p_seller,p_lock);
begin
 if not exists(select 1 from public.fulfillment_provider_accounts where operator_tenant_id=p_seller)
 and not app_private.has_fulfillment_client_capability(actor,p_seller,'client.catalog.manage') then raise exception 'company_catalog_manager_required' using errcode='42501';end if;
 return actor;
end$$;
revoke all on function app_private.require_company_catalog_manager(uuid,boolean) from public,anon,authenticated,service_role;
create function public.save_company_catalog_revision(p_seller uuid,p_book uuid,p_binding_version integer,p_request uuid,p_change jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_catalog_manager(p_seller,true);
 binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;
 payload jsonb;replay jsonb;result jsonb;section text;op text;idx integer;details jsonb;before_row jsonb;after_row jsonb;
 retail jsonb;wholesale jsonb;costs jsonb;new_book uuid;new_version integer;row_value jsonb;k text;
begin
 if p_book is null or p_request is null or p_binding_version is null or p_binding_version not between 1 and 2147483646
 or jsonb_typeof(p_change) is distinct from 'object' or length(p_change::text)>8000
 or (select array_agg(key order by key) from jsonb_object_keys(p_change) key) is distinct from array['details','index','operation','section']
 or coalesce(p_change->>'section','') not in('retail','wholesale') or coalesce(p_change->>'operation','') not in('edit','remove','restore')
 or jsonb_typeof(p_change->'index') is distinct from 'number' or p_change->>'index' !~ '^(0|[1-9][0-9]{0,2})$'
 then raise exception 'catalog_change_invalid' using errcode='22023';end if;
 section:=p_change->>'section';idx:=(p_change->>'index')::integer;op:=p_change->>'operation';details:=p_change->'details';
 if op='edit' then
  if jsonb_typeof(details) is distinct from 'object' or (select array_agg(key order by key) from jsonb_object_keys(details) key) is distinct from array['name','source_code','specification'] then raise exception 'catalog_details_invalid' using errcode='22023';end if;
  foreach k in array array['source_code','name','specification'] loop
   if jsonb_typeof(details->k) is distinct from 'string' or details->>k is distinct from btrim(details->>k)
    or details->>k ~ '[[:cntrl:]]' or length(details->>k)>(case k when 'source_code' then 200 when 'name' then 500 else 1000 end)
    or (k<>'specification' and length(details->>k)=0) then raise exception 'catalog_details_invalid' using errcode='22023';end if;
  end loop;
 elsif details is distinct from 'null'::jsonb then raise exception 'catalog_details_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('seller',p_seller,'book',p_book,'binding_version',p_binding_version,'change',p_change);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'company_catalog_revision',payload);
 perform app_private.require_company_catalog_manager(p_seller,true);
 if replay is not null then return replay;end if;
 perform pg_advisory_xact_lock(hashtextextended('company_price_revision',0));
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_seller for update nowait;
 if binding.book_id is distinct from p_book or binding.version<>p_binding_version then raise exception 'company_prices_changed' using errcode='40001';end if;
 perform app_private.require_company_catalog_manager(p_seller,true);
 select * into book from app_private.fulfillment_selling_price_books where id=p_book;
 retail:=book.retail_rows;wholesale:=book.wholesale_rows;
 before_row:=case when section='retail' then retail->idx else wholesale->idx end;
 if before_row is null then raise exception 'catalog_row_missing' using errcode='40001';end if;
 after_row:=before_row;
 if op='edit' then
  if coalesce(before_row->>'catalog_status','active')='removed' then raise exception 'catalog_row_removed' using errcode='22023';end if;
  if (details->>'source_code' is distinct from before_row->>'source_code' or details->>'specification' is distinct from before_row->>'specification') and exists(
   select 1 from app_private.fulfillment_selling_price_variants l where l.book_id=p_book and case when section='retail' then l.retail_index=idx else l.wholesale_index=idx end
  ) then raise exception 'catalog_registered_identity_locked' using errcode='23514';end if;
  after_row:=before_row||details;
 elsif op='remove' then after_row:=jsonb_set(before_row,'{catalog_status}','"removed"');
 else after_row:=jsonb_set(before_row,'{catalog_status}','"active"');end if;
 if op<>'remove' and exists(select 1 from jsonb_array_elements(case when section='retail' then retail else wholesale end) with ordinality r(value,n)
 where n<>idx+1 and coalesce(value->>'catalog_status','active')<>'removed' and lower(btrim(value->>'source_code'))=lower(btrim(after_row->>'source_code'))
 and lower(btrim(value->>'specification'))=lower(btrim(after_row->>'specification'))) then raise exception 'catalog_duplicate_identity' using errcode='23505';end if;
 new_book:=p_book;
 if after_row is distinct from before_row then
  if section='retail' then retail:=jsonb_set(retail,array[idx::text],after_row);else wholesale:=jsonb_set(wholesale,array[idx::text],after_row);end if;
  costs:=case when binding.owner_tenant_id=p_seller and exists(select 1 from public.fulfillment_provider_accounts where operator_tenant_id=p_seller) then book.cost_references else '[]'::jsonb end;
  new_book:=gen_random_uuid();select coalesce(max(version),0)+1 into new_version from app_private.fulfillment_selling_price_books where owner_tenant_id=p_seller;
  insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,currency,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)
   values(new_book,p_seller,new_version,book.currency,retail,wholesale,costs,book.source_sha256,'Reviewed company catalog revision',actor);
  if binding.owner_tenant_id=p_seller then
   perform 1 from app_private.fulfillment_selling_price_sellers where book_id=p_book and owner_tenant_id=p_seller order by seller_tenant_id for update nowait;
   update app_private.fulfillment_selling_price_variants l set book_id=new_book,version=l.version+1,approval_reference='Reviewed catalog revision'
    where l.book_id=p_book and exists(select 1 from app_private.fulfillment_selling_price_sellers s where s.seller_tenant_id=l.seller_tenant_id and s.book_id=p_book and s.owner_tenant_id=p_seller);
   update app_private.fulfillment_selling_price_sellers set book_id=new_book,version=version+1,approval_reference='Reviewed catalog revision' where book_id=p_book and owner_tenant_id=p_seller;
   update app_private.fulfillment_client_selling_prices a set book_id=new_book,version=a.version+1,updated_by=actor,updated_at=clock_timestamp()
    where a.book_id=p_book and exists(select 1 from public.fulfillment_provider_accounts p where p.id=a.provider_id and p.operator_tenant_id=p_seller);
  else
   update app_private.fulfillment_selling_price_variants set book_id=new_book,version=version+1,approval_reference='Company-owned catalog revision' where seller_tenant_id=p_seller and book_id=p_book;
   update app_private.fulfillment_selling_price_sellers set book_id=new_book,owner_tenant_id=p_seller,version=version+1,approval_reference='Company-owned catalog revision' where seller_tenant_id=p_seller;
  end if;
 end if;
 result:=jsonb_build_object('seller_tenant_id',p_seller,'actor_user_id',actor,'request_id',p_request,'previous_book_id',p_book,'book_id',new_book,
 'binding_version',binding.version+case when new_book=p_book then 0 else 1 end,'change',p_change,'invoices_changed',false,'orders_changed',false,'stock_changed',false,'payments_changed',false);
 insert into app_private.fulfillment_selling_price_events(actor_user_id,request_id,owner_tenant_id,event_kind,payload,result) values(actor,p_request,p_seller,'company_catalog_revision',payload,result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'company_catalog_revision',payload,result);
exception when lock_not_available then raise exception 'company_catalog_busy' using errcode='40001';end$$;
revoke all on function public.save_company_catalog_revision(uuid,uuid,integer,uuid,jsonb) from public,anon,service_role;
grant execute on function public.save_company_catalog_revision(uuid,uuid,integer,uuid,jsonb) to authenticated;
commit;
