-- Schema/ACL fingerprints only. No application rows, identities or credentials.
begin read only;
select jsonb_build_object(
  'functions', (select jsonb_object_agg(signature, fingerprint order by signature) from (
    select p.oid::regprocedure::text as signature,
      jsonb_build_object('definition',md5(replace(pg_get_functiondef(p.oid),chr(13),'')),
        'owner',pg_get_userbyid(p.proowner),
        'security_definer',p.prosecdef,'volatility',p.provolatile,
        'configuration',p.proconfig,
        'acl',coalesce((select jsonb_agg(jsonb_build_array(
            case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
            a.privilege_type,a.is_grantable) order by a.grantee=0,pg_get_userbyid(a.grantee),a.privilege_type)
          from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a),'[]'::jsonb)) as fingerprint
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','app_private') and p.prokind='f'
      and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
  ) f),
  'affected_tables', (select jsonb_object_agg(table_name, fingerprint order by table_name) from (
    select c.relname as table_name, jsonb_build_object(
      'owner',pg_get_userbyid(c.relowner),'rls',c.relrowsecurity,'forced_rls',c.relforcerowsecurity,
      'columns',(select jsonb_agg(jsonb_build_array(a.attname,a.atttypid::regtype::text,a.atttypmod,a.attnotnull,
          a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid)) order by a.attnum)
        from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
        where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),
      'constraints',(select jsonb_object_agg(conname,pg_get_constraintdef(oid) order by conname)
        from pg_constraint where conrelid=c.oid),
      'acl',coalesce((select jsonb_agg(jsonb_build_array(
          case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,a.privilege_type,a.is_grantable)
          order by a.grantee=0,pg_get_userbyid(a.grantee),a.privilege_type)
        from aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a),'[]'::jsonb),
      'policies',(select jsonb_object_agg(polname,jsonb_build_array(polcmd,polpermissive,
          pg_get_expr(polqual,polrelid),pg_get_expr(polwithcheck,polrelid)) order by polname)
        from pg_policy where polrelid=c.oid)
      ) as fingerprint
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname in ('bulk_buyer_accounts','fulfillment_stock_ledger','bulk_buyer_access_requests')
  ) t)
) as fingerprint;
rollback;
