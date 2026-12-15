begin;
do $eleven$
 declare seller uuid;binding app_private.fulfillment_selling_price_sellers;oldbook app_private.fulfillment_selling_price_books;newbook uuid;newversion integer;newrows jsonb;
  changes constant jsonb:='[{"source_code":"GTT1200P30","name":"Glutathione — Pharmaceutical vial","specification":"1,200 mg; 30 mL vial","sale_unit_label":"Vial","tier_2":{"single":12100,"six":72600,"ten":121000,"twelve":133100},"tier_3":{"single":null,"six":null,"ten":null,"twelve":null}}]'::jsonb;approval text:='Owner confirmed actual purchase cost $22 per single Glutathione 1,200 mg / 30 mL vial. Approved Tier 2 cost times5.5, twelve supplies twelve and bills eleven. Distinct from10mL. Preserve other prices, Top Tier, stock and historical quotes. December1,2026. Source strada-fulfillment';
 begin
  perform pg_advisory_xact_lock(hashtextextended('company_price_revision',0));
  select id into strict seller from public.tenants where slug='strada-fulfillment' and deleted_at is null;
  select * into strict binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=seller for update nowait;
  select * into strict oldbook from app_private.fulfillment_selling_price_books where id=binding.book_id;
  if oldbook.approval_reference=approval then return;end if;
  if binding.owner_tenant_id<>seller or binding.status<>'active' or oldbook.version<>46 or binding.version<>46
   or md5(oldbook.retail_rows::text)<>'6395a5f5d948faa72c7f87b93defd19a' or md5(oldbook.wholesale_rows::text)<>'2cfb95b7192d7753132d82d9297bbcf0' or md5(oldbook.cost_references::text)<>'20bd89d21e7b45821bb88a58ccddd9a6'
   or jsonb_array_length(oldbook.wholesale_rows)<>153 or jsonb_array_length(oldbook.wholesale_rows)>999 then raise exception 'eleven_price_predecessor_changed';end if;
  if exists(select 1 from jsonb_array_elements(oldbook.wholesale_rows)a join jsonb_array_elements(changes)b on a->>'source_code'=b->>'source_code') then raise exception 'eleven_price_identity_exists';end if;
  newrows:=oldbook.wholesale_rows||changes;
  select gen_random_uuid(),coalesce(max(version),0)+1 into newbook,newversion from app_private.fulfillment_selling_price_books where owner_tenant_id=seller;
  insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,currency,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)
   values(newbook,seller,newversion,oldbook.currency,oldbook.retail_rows,newrows,oldbook.cost_references,oldbook.source_sha256,approval,oldbook.approved_by);
  perform 1 from app_private.fulfillment_selling_price_sellers where book_id=oldbook.id and owner_tenant_id=seller order by seller_tenant_id for update nowait;
  update app_private.fulfillment_selling_price_variants l set book_id=newbook,version=l.version+1,approval_reference=approval where l.book_id=oldbook.id and exists(select 1 from app_private.fulfillment_selling_price_sellers s where s.seller_tenant_id=l.seller_tenant_id and s.book_id=oldbook.id and s.owner_tenant_id=seller);
  update app_private.fulfillment_selling_price_sellers set book_id=newbook,version=version+1,approval_reference=approval where book_id=oldbook.id and owner_tenant_id=seller;
  update app_private.fulfillment_client_selling_prices a set book_id=newbook,version=a.version+1,updated_at=clock_timestamp() where a.book_id=oldbook.id and exists(select 1 from public.fulfillment_provider_accounts p where p.id=a.provider_id and p.operator_tenant_id=seller);
  insert into app_private.fulfillment_selling_price_events(actor_user_id,request_id,owner_tenant_id,event_kind,payload,result)
   values(oldbook.approved_by,md5(approval)::uuid,seller,'owner_approved_glutathione_thirty_ml',jsonb_build_object('previous_book_id',oldbook.id,'approval_reference',approval,'rows',changes),jsonb_build_object('book_id',newbook,'added_rows',1,'stock_changed',false,'purchase_costs_changed',false,'existing_quotes_changed',false));
 end $eleven$;
do $eleven$
 declare seller uuid;binding app_private.fulfillment_selling_price_sellers;oldbook app_private.fulfillment_selling_price_books;newbook uuid;newversion integer;newrows jsonb;
  changes constant jsonb:='[{"source_code":"GTT1200P30","name":"Glutathione — Pharmaceutical vial","specification":"1,200 mg; 30 mL vial","sale_unit_label":"Vial","tier_2":{"single":12100,"six":72600,"ten":121000,"twelve":133100},"tier_3":{"single":null,"six":null,"ten":null,"twelve":null}}]'::jsonb;approval text:='Owner confirmed actual purchase cost $22 per single Glutathione 1,200 mg / 30 mL vial. Approved Tier 2 cost times5.5, twelve supplies twelve and bills eleven. Distinct from10mL. Preserve other prices, Top Tier, stock and historical quotes. December1,2026. Source strada-vitality';
 begin
  perform pg_advisory_xact_lock(hashtextextended('company_price_revision',0));
  select id into strict seller from public.tenants where slug='strada-vitality' and deleted_at is null;
  select * into strict binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=seller for update nowait;
  select * into strict oldbook from app_private.fulfillment_selling_price_books where id=binding.book_id;
  if oldbook.approval_reference=approval then return;end if;
  if binding.owner_tenant_id<>seller or binding.status<>'active' or oldbook.version<>302 or binding.version<>304
   or md5(oldbook.retail_rows::text)<>'3ceb404b0a8375551d2c45077e4652a1' or md5(oldbook.wholesale_rows::text)<>'748774a3d7d9a545e6ae9099996afb37' or md5(oldbook.cost_references::text)<>'d751713988987e9331980363e24189ce'
   or jsonb_array_length(oldbook.wholesale_rows)<>154 or jsonb_array_length(oldbook.wholesale_rows)>999 then raise exception 'eleven_price_predecessor_changed';end if;
  if exists(select 1 from jsonb_array_elements(oldbook.wholesale_rows)a join jsonb_array_elements(changes)b on a->>'source_code'=b->>'source_code') then raise exception 'eleven_price_identity_exists';end if;
  newrows:=oldbook.wholesale_rows||changes;
  select gen_random_uuid(),coalesce(max(version),0)+1 into newbook,newversion from app_private.fulfillment_selling_price_books where owner_tenant_id=seller;
  insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,currency,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)
   values(newbook,seller,newversion,oldbook.currency,oldbook.retail_rows,newrows,oldbook.cost_references,oldbook.source_sha256,approval,oldbook.approved_by);
  perform 1 from app_private.fulfillment_selling_price_sellers where book_id=oldbook.id and owner_tenant_id=seller order by seller_tenant_id for update nowait;
  update app_private.fulfillment_selling_price_variants l set book_id=newbook,version=l.version+1,approval_reference=approval where l.book_id=oldbook.id and exists(select 1 from app_private.fulfillment_selling_price_sellers s where s.seller_tenant_id=l.seller_tenant_id and s.book_id=oldbook.id and s.owner_tenant_id=seller);
  update app_private.fulfillment_selling_price_sellers set book_id=newbook,version=version+1,approval_reference=approval where book_id=oldbook.id and owner_tenant_id=seller;
  update app_private.fulfillment_client_selling_prices a set book_id=newbook,version=a.version+1,updated_at=clock_timestamp() where a.book_id=oldbook.id and exists(select 1 from public.fulfillment_provider_accounts p where p.id=a.provider_id and p.operator_tenant_id=seller);
  insert into app_private.fulfillment_selling_price_events(actor_user_id,request_id,owner_tenant_id,event_kind,payload,result)
   values(oldbook.approved_by,md5(approval)::uuid,seller,'owner_approved_glutathione_thirty_ml',jsonb_build_object('previous_book_id',oldbook.id,'approval_reference',approval,'rows',changes),jsonb_build_object('book_id',newbook,'added_rows',1,'stock_changed',false,'purchase_costs_changed',false,'existing_quotes_changed',false));
 end $eleven$;
do $cost$
declare seller uuid;b app_private.fulfillment_selling_price_books;existing app_private.fulfillment_company_cost_profiles;rules jsonb;ref text:='Owner confirmed $22 per Glutathione1200mg30mL vial; normalized cost basis $220 per ten; source GTT1200P30. December1,2026.';
begin
 select id into strict seller from public.tenants where slug='strada-fulfillment' and deleted_at is null;
 select book.* into strict b from app_private.fulfillment_selling_price_sellers s join app_private.fulfillment_selling_price_books book on book.id=s.book_id where s.seller_tenant_id=seller and s.owner_tenant_id=seller and s.status='active';
 if b.wholesale_rows->153 is distinct from '{"source_code":"GTT1200P30","name":"Glutathione — Pharmaceutical vial","specification":"1,200 mg; 30 mL vial","sale_unit_label":"Vial","tier_2":{"single":12100,"six":72600,"ten":121000,"twelve":133100},"tier_3":{"single":null,"six":null,"ten":null,"twelve":null}}'::jsonb then raise exception 'glut_thirty_cost_source_changed';end if;
 rules:=jsonb_build_object('retail',null,'materials',null,'tier_3',jsonb_build_object('single',null,'six',null,'ten',null,'twelve',null),'tier_2',jsonb_build_object('single',jsonb_build_object('numerator',11,'denominator',20,'fee_cents',0),'six',jsonb_build_object('numerator',33,'denominator',10,'fee_cents',0),'ten',jsonb_build_object('numerator',11,'denominator',2,'fee_cents',0),'twelve',jsonb_build_object('numerator',121,'denominator',20,'fee_cents',0)));
 if app_private.company_price_rules(22000,rules->'tier_2',b.wholesale_rows->153->'tier_2') is distinct from b.wholesale_rows->153->'tier_2' then raise exception 'glut_thirty_formula_mismatch';end if;
 select * into existing from app_private.fulfillment_company_cost_profiles where seller_tenant_id=seller and wholesale_index=153 for update;
 if found then
  if existing.profile_key='-:153' and existing.retail_index is null and existing.cost_cents=22000 and existing.rules=rules then return;end if;
  raise exception 'glut_thirty_cost_profile_changed';
 end if;
 insert into app_private.fulfillment_company_cost_profiles(seller_tenant_id,profile_key,retail_index,wholesale_index,cost_cents,rules,version,updated_by)values(seller,'-:153',null,153,22000,rules,1,b.approved_by);
 insert into app_private.fulfillment_selling_price_events(actor_user_id,request_id,owner_tenant_id,event_kind,payload,result)values(b.approved_by,md5(ref)::uuid,seller,'owner_confirmed_glutathione_purchase_cost',jsonb_build_object('reference',ref,'source_code','GTT1200P30','purchase_units',1,'purchase_cost_cents',2200),jsonb_build_object('normalized_cost_ten_cents',22000,'wholesale_index',153,'stock_changed',false));
end $cost$;
commit;
