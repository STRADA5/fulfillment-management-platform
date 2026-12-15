-- Metadata only. No application rows, Auth identities, secrets or sequence values.
-- Review this query before running it on any separately approved hosted target.
begin read only;
set local search_path = pg_catalog, public, app_private;
select jsonb_build_object(
  'format_version', 1,
  'server_major', current_setting('server_version_num')::integer / 10000,
  'schemas', (select coalesce(jsonb_object_agg(n.nspname, jsonb_build_object(
    'owner', pg_get_userbyid(n.nspowner),
    'acl', (select coalesce(jsonb_agg(jsonb_build_array(
      case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
      pg_get_userbyid(a.grantor),a.privilege_type,a.is_grantable)
      order by a.grantee=0,pg_get_userbyid(a.grantee) collate "C",pg_get_userbyid(a.grantor) collate "C",a.privilege_type), '[]'::jsonb)
      from aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a)
  )), '{}'::jsonb) from pg_namespace n where n.nspname in ('public','app_private')),
  'functions', (select coalesce(jsonb_object_agg(format('%I.%I(%s)',n.nspname,p.proname,oidvectortypes(p.proargtypes)), jsonb_build_object(
    'definition', md5(replace(pg_get_functiondef(p.oid),chr(13),'')),
    'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,
    'volatility',p.provolatile,'configuration',p.proconfig,
    'acl',(select coalesce(jsonb_agg(jsonb_build_array(
      case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
      pg_get_userbyid(a.grantor),a.privilege_type,a.is_grantable)
      order by a.grantee=0,pg_get_userbyid(a.grantee) collate "C",pg_get_userbyid(a.grantor) collate "C",a.privilege_type), '[]'::jsonb)
      from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a)
  )), '{}'::jsonb) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','app_private') and p.prokind in ('f','p')
      and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')),
  'relations', (select coalesce(jsonb_object_agg(n.nspname||'.'||c.relname, jsonb_build_object(
    'kind',c.relkind,'owner',pg_get_userbyid(c.relowner),'rls',c.relrowsecurity,'forced_rls',c.relforcerowsecurity,
    'options',c.reloptions,
    'acl',(select coalesce(jsonb_agg(jsonb_build_array(
      case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
      pg_get_userbyid(a.grantor),a.privilege_type,a.is_grantable)
      order by a.grantee=0,pg_get_userbyid(a.grantee) collate "C",pg_get_userbyid(a.grantor) collate "C",a.privilege_type), '[]'::jsonb)
      from aclexplode(coalesce(c.relacl,acldefault(case when c.relkind='S' then 's'::"char" else 'r'::"char" end,c.relowner))) a),
    'columns',(select coalesce(jsonb_agg(jsonb_build_object(
      'name',a.attname,'type',a.atttypid::regtype::text,'modifier',a.atttypmod,'not_null',a.attnotnull,
      'identity',a.attidentity,'generated',a.attgenerated,'default',pg_get_expr(d.adbin,d.adrelid),
      'collation',case when a.attcollation=0 then null else a.attcollation::regcollation::text end,
      'acl',(select coalesce(jsonb_agg(jsonb_build_array(
        case when x.grantee=0 then 'PUBLIC' else pg_get_userbyid(x.grantee) end,
        pg_get_userbyid(x.grantor),x.privilege_type,x.is_grantable)
        order by x.grantee=0,pg_get_userbyid(x.grantee) collate "C",pg_get_userbyid(x.grantor) collate "C",x.privilege_type),'[]'::jsonb)
        from aclexplode(a.attacl) x)
      ) order by a.attnum),'[]'::jsonb)
      from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
      where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),
    'constraints',(select coalesce(jsonb_object_agg(conname,jsonb_build_array(
      pg_get_constraintdef(oid),convalidated,condeferrable,condeferred)),'{}'::jsonb) from pg_constraint where conrelid=c.oid),
    'indexes',(select coalesce(jsonb_object_agg(i.relname,jsonb_build_array(
      pg_get_indexdef(i.oid),x.indisvalid,x.indisready)),'{}'::jsonb)
      from pg_index x join pg_class i on i.oid=x.indexrelid where x.indrelid=c.oid),
    'triggers',(select coalesce(jsonb_object_agg(t.tgname,jsonb_build_array(
      pg_get_triggerdef(t.oid),t.tgenabled)),'{}'::jsonb) from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal),
    'policies',(select coalesce(jsonb_object_agg(p.polname,jsonb_build_object(
      'command',p.polcmd,'permissive',p.polpermissive,
      'roles',(select jsonb_agg(case when r=0 then 'PUBLIC' else pg_get_userbyid(r) end
        order by r=0,pg_get_userbyid(r) collate "C") from unnest(p.polroles) r),
      'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid))),'{}'::jsonb)
      from pg_policy p where p.polrelid=c.oid),
    'view',case when c.relkind in ('v','m') then pg_get_viewdef(c.oid) else null end,
    'sequence',(select jsonb_build_array(s.seqtypid::regtype::text,s.seqstart,s.seqincrement,s.seqmin,s.seqmax,s.seqcache,s.seqcycle)
      from pg_sequence s where s.seqrelid=c.oid)
  )), '{}'::jsonb) from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','app_private') and c.relkind in ('r','p','v','m','S','f')
      and not exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e'))
) as fingerprint;
rollback;
