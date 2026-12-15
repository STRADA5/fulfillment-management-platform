begin;
do $bac$
 declare seller uuid;binding app_private.fulfillment_selling_price_sellers;oldbook app_private.fulfillment_selling_price_books;
  newbook uuid;newversion integer;retail jsonb;wholesale jsonb;item jsonb;idx integer;profile app_private.fulfillment_company_cost_profiles;rules jsonb;
  approval text:='Owner approved BAC water Tier 2 selling prices: 3 mL $4, 10 mL $10, 30 mL $32; six and ten bill all units, twelve bills eleven. Purchase costs, Retail amounts and Top Tier preserved. December 1, 2026. Source strada-fulfillment';
 begin
  perform pg_advisory_xact_lock(hashtextextended('company_price_revision',0));
  select id into strict seller from public.tenants where slug='strada-fulfillment' and deleted_at is null;
  select * into strict binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=seller for update nowait;
  select * into strict oldbook from app_private.fulfillment_selling_price_books where id=binding.book_id;
  if oldbook.approval_reference=approval then return;end if;
  if binding.owner_tenant_id<>seller or binding.status<>'active' or oldbook.version<>42 or binding.version<>42
   or md5(oldbook.retail_rows::text)<>'cc707f9e0cb31d51148b9dd919e2288e' or md5(oldbook.wholesale_rows::text)<>'17b1f4529285f7976489b6e7d99ec395' or md5(oldbook.cost_references::text)<>'20bd89d21e7b45821bb88a58ccddd9a6'
   then raise exception 'bac_price_predecessor_changed';end if;
  retail:=oldbook.retail_rows;wholesale:=oldbook.wholesale_rows;
  if jsonb_array_length(wholesale)<>124 or jsonb_array_length(wholesale)>998
   or wholesale->101->>'source_code'<>'BAC' or wholesale->101->>'specification'<>'3 mL'
   or retail->141->>'source_code'<>'BA3' or retail->142->>'source_code'<>'BA10'
   or exists(select 1 from jsonb_array_elements(wholesale)r where r->>'source_code' in('BA10','BA30'))
   then raise exception 'bac_price_identity_changed';end if;
  wholesale:=jsonb_set(wholesale,'{101,tier_2}','{"single":400,"six":2400,"ten":4000,"twelve":4400}'::jsonb,false);
  wholesale:=wholesale||jsonb_build_array(
   jsonb_build_object('source_code','BA10','name','BAC water','specification','10 mL per vial','sale_unit_label','Vial','tier_2','{"single":1000,"six":6000,"ten":10000,"twelve":11000}'::jsonb,'tier_3','{"single":null,"six":null,"ten":null,"twelve":null}'::jsonb),
   jsonb_build_object('source_code','BA30','name','BAC water','specification','30 mL per vial','sale_unit_label','Vial','tier_2','{"single":3200,"six":19200,"ten":32000,"twelve":35200}'::jsonb,'tier_3','{"single":null,"six":null,"ten":null,"twelve":null}'::jsonb));
  -- Owner explicitly identified the water volumes; preserve every Retail amount.
  if retail->141->>'specification'='3g 10 vials' then retail:=jsonb_set(retail,'{141,specification}',to_jsonb('3 mL per vial; 10 vials'::text),false);end if;
  select gen_random_uuid(),coalesce(max(version),0)+1 into newbook,newversion from app_private.fulfillment_selling_price_books where owner_tenant_id=seller;
  insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,currency,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)
   values(newbook,seller,newversion,oldbook.currency,retail,wholesale,oldbook.cost_references,oldbook.source_sha256,approval,oldbook.approved_by);
  perform 1 from app_private.fulfillment_selling_price_sellers where book_id=oldbook.id and owner_tenant_id=seller order by seller_tenant_id for update nowait;
  update app_private.fulfillment_selling_price_variants l set book_id=newbook,version=l.version+1,approval_reference=approval where l.book_id=oldbook.id and exists(select 1 from app_private.fulfillment_selling_price_sellers s where s.seller_tenant_id=l.seller_tenant_id and s.book_id=oldbook.id and s.owner_tenant_id=seller);
  update app_private.fulfillment_selling_price_sellers set book_id=newbook,version=version+1,approval_reference=approval where book_id=oldbook.id and owner_tenant_id=seller;
  update app_private.fulfillment_client_selling_prices a set book_id=newbook,version=a.version+1,updated_at=clock_timestamp() where a.book_id=oldbook.id and exists(select 1 from public.fulfillment_provider_accounts p where p.id=a.provider_id and p.operator_tenant_id=seller);
  for profile in select * from app_private.fulfillment_company_cost_profiles where seller_tenant_id=seller and wholesale_index=101 and cost_cents is not null for update loop
   rules:=jsonb_build_object('single',jsonb_build_object('numerator',400,'denominator',profile.cost_cents,'fee_cents',0),'six',jsonb_build_object('numerator',2400,'denominator',profile.cost_cents,'fee_cents',0),'ten',jsonb_build_object('numerator',4000,'denominator',profile.cost_cents,'fee_cents',0),'twelve',jsonb_build_object('numerator',4400,'denominator',profile.cost_cents,'fee_cents',0));
   update app_private.fulfillment_company_cost_profiles set rules=jsonb_set(profile.rules,'{tier_2}',rules),version=version+1,updated_at=clock_timestamp() where seller_tenant_id=seller and profile_key=profile.profile_key;
  end loop;
  insert into app_private.fulfillment_selling_price_events(actor_user_id,request_id,owner_tenant_id,event_kind,payload,result)
   values(oldbook.approved_by,md5(approval)::uuid,seller,'owner_approved_bac_water_tier_two_prices',jsonb_build_object('previous_book_id',oldbook.id,'approval_reference',approval,'single_prices_cents',jsonb_build_object('3mL',400,'10mL',1000,'30mL',3200),'twelve_billed_units',11),jsonb_build_object('book_id',newbook,'updated_rows',1,'added_rows',2,'stock_changed',false,'purchase_costs_changed',false,'existing_quotes_changed',false));
 end $bac$;
do $bac$
 declare seller uuid;binding app_private.fulfillment_selling_price_sellers;oldbook app_private.fulfillment_selling_price_books;
  newbook uuid;newversion integer;retail jsonb;wholesale jsonb;item jsonb;idx integer;profile app_private.fulfillment_company_cost_profiles;rules jsonb;
  approval text:='Owner approved BAC water Tier 2 selling prices: 3 mL $4, 10 mL $10, 30 mL $32; six and ten bill all units, twelve bills eleven. Purchase costs, Retail amounts and Top Tier preserved. December 1, 2026. Source strada-vitality';
 begin
  perform pg_advisory_xact_lock(hashtextextended('company_price_revision',0));
  select id into strict seller from public.tenants where slug='strada-vitality' and deleted_at is null;
  select * into strict binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=seller for update nowait;
  select * into strict oldbook from app_private.fulfillment_selling_price_books where id=binding.book_id;
  if oldbook.approval_reference=approval then return;end if;
  if binding.owner_tenant_id<>seller or binding.status<>'active' or oldbook.version<>298 or binding.version<>300
   or md5(oldbook.retail_rows::text)<>'0ee82920bf7b8522ac22cf11c965a328' or md5(oldbook.wholesale_rows::text)<>'a33d0a2b4b638b48161d88c54a4d0f53' or md5(oldbook.cost_references::text)<>'d751713988987e9331980363e24189ce'
   then raise exception 'bac_price_predecessor_changed';end if;
  retail:=oldbook.retail_rows;wholesale:=oldbook.wholesale_rows;
  if jsonb_array_length(wholesale)<>126 or jsonb_array_length(wholesale)>998
   or wholesale->101->>'source_code'<>'BAC' or wholesale->101->>'specification'<>'3 mL'
   or retail->141->>'source_code'<>'BA3' or retail->142->>'source_code'<>'BA10'
   or exists(select 1 from jsonb_array_elements(wholesale)r where r->>'source_code' in('BA10','BA30'))
   then raise exception 'bac_price_identity_changed';end if;
  wholesale:=jsonb_set(wholesale,'{101,tier_2}','{"single":400,"six":2400,"ten":4000,"twelve":4400}'::jsonb,false);
  wholesale:=wholesale||jsonb_build_array(
   jsonb_build_object('source_code','BA10','name','BAC water','specification','10 mL per vial','sale_unit_label','Vial','tier_2','{"single":1000,"six":6000,"ten":10000,"twelve":11000}'::jsonb,'tier_3','{"single":null,"six":null,"ten":null,"twelve":null}'::jsonb),
   jsonb_build_object('source_code','BA30','name','BAC water','specification','30 mL per vial','sale_unit_label','Vial','tier_2','{"single":3200,"six":19200,"ten":32000,"twelve":35200}'::jsonb,'tier_3','{"single":null,"six":null,"ten":null,"twelve":null}'::jsonb));
  -- Owner explicitly identified the water volumes; preserve every Retail amount.
  if retail->141->>'specification'='3g 10 vials' then retail:=jsonb_set(retail,'{141,specification}',to_jsonb('3 mL per vial; 10 vials'::text),false);end if;
  select gen_random_uuid(),coalesce(max(version),0)+1 into newbook,newversion from app_private.fulfillment_selling_price_books where owner_tenant_id=seller;
  insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,currency,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)
   values(newbook,seller,newversion,oldbook.currency,retail,wholesale,oldbook.cost_references,oldbook.source_sha256,approval,oldbook.approved_by);
  perform 1 from app_private.fulfillment_selling_price_sellers where book_id=oldbook.id and owner_tenant_id=seller order by seller_tenant_id for update nowait;
  update app_private.fulfillment_selling_price_variants l set book_id=newbook,version=l.version+1,approval_reference=approval where l.book_id=oldbook.id and exists(select 1 from app_private.fulfillment_selling_price_sellers s where s.seller_tenant_id=l.seller_tenant_id and s.book_id=oldbook.id and s.owner_tenant_id=seller);
  update app_private.fulfillment_selling_price_sellers set book_id=newbook,version=version+1,approval_reference=approval where book_id=oldbook.id and owner_tenant_id=seller;
  update app_private.fulfillment_client_selling_prices a set book_id=newbook,version=a.version+1,updated_at=clock_timestamp() where a.book_id=oldbook.id and exists(select 1 from public.fulfillment_provider_accounts p where p.id=a.provider_id and p.operator_tenant_id=seller);
  for profile in select * from app_private.fulfillment_company_cost_profiles where seller_tenant_id=seller and wholesale_index=101 and cost_cents is not null for update loop
   rules:=jsonb_build_object('single',jsonb_build_object('numerator',400,'denominator',profile.cost_cents,'fee_cents',0),'six',jsonb_build_object('numerator',2400,'denominator',profile.cost_cents,'fee_cents',0),'ten',jsonb_build_object('numerator',4000,'denominator',profile.cost_cents,'fee_cents',0),'twelve',jsonb_build_object('numerator',4400,'denominator',profile.cost_cents,'fee_cents',0));
   update app_private.fulfillment_company_cost_profiles set rules=jsonb_set(profile.rules,'{tier_2}',rules),version=version+1,updated_at=clock_timestamp() where seller_tenant_id=seller and profile_key=profile.profile_key;
  end loop;
  insert into app_private.fulfillment_selling_price_events(actor_user_id,request_id,owner_tenant_id,event_kind,payload,result)
   values(oldbook.approved_by,md5(approval)::uuid,seller,'owner_approved_bac_water_tier_two_prices',jsonb_build_object('previous_book_id',oldbook.id,'approval_reference',approval,'single_prices_cents',jsonb_build_object('3mL',400,'10mL',1000,'30mL',3200),'twelve_billed_units',11),jsonb_build_object('book_id',newbook,'updated_rows',1,'added_rows',2,'stock_changed',false,'purchase_costs_changed',false,'existing_quotes_changed',false));
 end $bac$;
commit;
