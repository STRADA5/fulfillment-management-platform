"""Exact-source, statement-aware extraction. Runs locally; never connects to databases.
Selected DDL is dependency-closed, functions use latest definitions at pinned source.
"""
from pathlib import Path
import re,json,subprocess,argparse
BASE='a390fd8a06061d85e948cb9a201c3664685d886c'
parser=argparse.ArgumentParser(description='Regenerate audited standalone SQL from an explicit pinned Suite source checkout; never connects to databases.')
parser.add_argument('--source-checkout',required=True,type=Path)
args=parser.parse_args()
ROOT=args.source_checkout.resolve()
OUT=Path(__file__).resolve().parent

def split(sql):
    start=i=0; quote=None; dollar=None; comment=None
    while i<len(sql):
        c=sql[i:i+2]
        if comment:
            if comment=='line' and sql[i]=='\n':comment=None
            elif comment=='block' and c=='*/':comment=None;i+=1
        elif dollar:
            if sql.startswith(dollar,i):i+=len(dollar)-1;dollar=None
        elif quote:
            if sql[i]==quote:
                if sql[i:i+2]==quote*2:i+=1
                else:quote=None
        elif c=='--':comment='line';i+=1
        elif c=='/*':comment='block';i+=1
        elif sql[i] in "'\"":quote=sql[i]
        elif sql[i]=='$':
            m=re.match(r'\$[a-zA-Z_0-9]*\$',sql[i:])
            if m:dollar=m[0];i+=len(dollar)-1
        elif sql[i]==';':yield sql[start:i+1];start=i+1
        i+=1
    if sql[start:].strip():yield sql[start:]

def clean(s):return re.sub(r'/\*.*?\*/|--[^\n]*','',s,flags=re.S).strip()
def refs(s):return set(re.findall(r'(?:public|app_private)\.([a-z_][a-z_0-9]*)',s))
files=subprocess.check_output(['git','ls-tree','-r','--name-only',BASE,'supabase/migrations'],cwd=ROOT,text=True).splitlines()
records=[];functions={};tables={}
for f in files:
    src=subprocess.check_output(['git','show',f'{BASE}:{f}'],cwd=ROOT,text=True)
    for raw in split(src):
        s=clean(raw);rec=(f,raw,s);records.append(rec)
        m=re.match(r'create\s+(?:or replace\s+)?function\s+((?:public|app_private)\.[a-z_0-9]+)',s,re.I)
        if m:functions[m[1]]=rec
        m=re.match(r'create table\s+(?:if not exists\s+)?public\.([a-z_0-9]+)',s,re.I)
        if m:tables[m[1]]=rec
selected=[f for f in files if '202609' in f and ('fulfillment' in f)]
# All operator modules, no mobile rollout, export/support, or Suite monthly billing.
selected=[f for f in selected if not any(x in f for x in ['mobile_v2','access_billing'])]
selected += [f for f in files if any(x in f for x in ['fulfillment_online_pos','fulfillment_payment_hardware'])]
roots=set()
for f,raw,s in records:
    if f in selected:
        m=re.match(r'create\s+(?:or replace\s+)?function\s+((?:public|app_private)\.[a-z_0-9]+)',s,re.I)
        if m:roots.add(m[1])
# Service/payment webhook functions never exposed in this independent release.
# All selected provider service functions retained; final ACL separates service-only calls.
roots.update(['public.process_verified_payment_webhook','public.process_stripe_financial_event','public.revoke_oauth_payment_provider'])
fn=set();todo=list(roots);table_set=set()
while todo:
    name=todo.pop()
    if name in fn or name not in functions:continue
    fn.add(name);s=functions[name][2]
    for schema,symbol in re.findall(r'(public|app_private)\.([a-z_][a-z_0-9]*)',s):
        qualified=f'{schema}.{symbol}'
        if qualified in functions and qualified not in fn:todo.append(qualified)
        elif symbol in tables:table_set.add(symbol)
# Get declaration tables for selected operational modules too.
for f,raw,s in records:
    if f in selected:
        m=re.match(r'create table\s+(?:if not exists\s+)?public\.([a-z_0-9]+)',s,re.I)
        if m:table_set.add(m[1])
changed=True
while changed:
    before=len(table_set)
    for f,raw,s in records:
        m=re.match(r'(?:create table\s+(?:if not exists\s+)?|alter table\s+(?:if exists\s+)?)public\.([a-z_0-9]+)',s,re.I)
        if m and m[1] in table_set:
            table_set.update(refs(s)&tables.keys())
    changed=len(table_set)!=before
# Include trigger integrity and audit enforcement for selected tables, then close dependencies.
trigger_records=[]
for rec in records:
    f,raw,s=rec
    m=re.match(r'create (?:constraint )?trigger .*? on public\.([a-z_0-9]+)',s,re.I|re.S)
    if m and m[1] in table_set and (f in selected or 'order_payment_ledger' in f or 'fulfillment_usage_ledger_foundation' in f):
        trigger_records.append(rec)
        todo.extend(f'{a}.{b}' for a,b in re.findall(r'execute (?:function|procedure) (public|app_private)\.([a-z_0-9]+)',s))
while todo:
    name=todo.pop()
    if name in fn or name not in functions:continue
    fn.add(name);s=functions[name][2]
    for a,b in re.findall(r'(public|app_private)\.([a-z_][a-z_0-9]*)',s):
        key=f'{a}.{b}'
        if key in functions and key not in fn:todo.append(key)
        elif b in tables:table_set.add(b)
changed=True
while changed:
    before=len(table_set)
    for f,raw,s in records:
        m=re.match(r'(?:create table\s+(?:if not exists\s+)?|alter table\s+(?:if exists\s+)?)public\.([a-z_0-9]+)',s,re.I)
        if m and m[1] in table_set:table_set.update(refs(s)&tables.keys())
    changed=len(table_set)!=before
# Everything remains RPC-only. Table policies from Suite are deliberately not copied.
head="-- Extracted from StradaSuite "+BASE+". No production records or credentials.\nINSTALL_GUARD\ncreate schema if not exists app_private;\ncreate extension if not exists pgcrypto;\n"

core=[];module=[];manifest=[]
index_names={re.match(r'create\s+(?:unique\s+)?index\s+(?:if not exists\s+)?([a-z_0-9]+)\s+on\s+public\.([a-z_0-9]+)',r[2],re.I)[1] for r in records if re.match(r'create\s+(?:unique\s+)?index\s+(?:if not exists\s+)?([a-z_0-9]+)\s+on\s+public\.([a-z_0-9]+)',r[2],re.I) and re.match(r'create\s+(?:unique\s+)?index\s+(?:if not exists\s+)?([a-z_0-9]+)\s+on\s+public\.([a-z_0-9]+)',r[2],re.I)[2] in table_set}
for f,raw,s in records:
    m=re.match(r'(?:create table\s+(?:if not exists\s+)?|alter table\s+(?:if exists\s+)?)public\.([a-z_0-9]+)',s,re.I)
    index=re.match(r'create\s+(?:unique\s+)?index\s+(?:if not exists\s+)?[a-z_0-9]+\s+on\s+public\.([a-z_0-9]+)',s,re.I)
    dropindex=re.match(r'drop index\s+(?:if exists\s+)?(?:public\.)?([a-z_0-9]+)',s,re.I)
    if dropindex and dropindex[1] in index_names:core.append(raw)
    if (m and m[1] in table_set) or (index and index[1] in table_set):
        core.append('-- source: '+f+'\n'+raw);manifest.append({'kind':'table-ddl','source':f,'table':m[1] if m else index[1]})
# Immutable validation helpers used by table constraints must precede their DDL.
pre=[]
for f,raw,s in records:
    if re.match(r'alter table|create table|create (?:unique )?index',s,re.I):
        for a,b in re.findall(r'(public|app_private)\.([a-z_][a-z_0-9]*)\s*\(',s):
            key=f'{a}.{b}'
            if key in functions and ('immutable' in functions[key][2].lower() or key=='app_private.is_valid_timezone_name'):
                if functions[key][1] not in pre:pre.append(functions[key][1]);fn.add(key)
pre_names={name for name,rec in functions.items() if rec[1] in pre}
pre_todo=list(pre_names)
while pre_todo:
    name=pre_todo.pop()
    for a,b in re.findall(r'(public|app_private)\.([a-z_][a-z_0-9]*)\s*\(',functions[name][2]):
        key=f'{a}.{b}'
        if key in functions and key not in pre_names:pre_names.add(key);pre_todo.append(key);fn.add(key)
pre=[];pending=set(pre_names)
while pending:
    ready=[n for n in sorted(pending) if not ({f'{a}.{b}' for a,b in re.findall(r'(public|app_private)\.([a-z_][a-z_0-9]*)\s*\(',functions[n][2])}-{n})&pending]
    if not ready:raise RuntimeError('DDL helper cycle')
    for n in ready:pre.append(functions[n][1]);pending.remove(n)
# Defining latest SQL functions needs referenced functions earlier. PL/pgSQL resolves at runtime.
remaining=set(fn);ordered=[]
while remaining:
    ready=[]
    for name in sorted(remaining):
        s=functions[name][2];deps={f'{a}.{b}' for a,b in re.findall(r'(public|app_private)\.([a-z_][a-z_0-9]*)\s*\(',s)}-{name}
        if not(deps&remaining):ready.append(name)
    if not ready:ready=[sorted(remaining)[0]]
    for name in ready:ordered.append(name);remaining.remove(name)
for name in ordered:
    f,raw,s=functions[name];module.append('-- source: '+f+'\n'+re.sub(r'create\s+function', 'create or replace function', raw, count=1, flags=re.I));manifest.append({'kind':'function','source':f,'symbol':name})
# Default deny, and expose only public operator functions, never private helpers.
security=['grant usage on schema public to authenticated,service_role;']
for t in sorted(table_set):security += [f'alter table public.{t} enable row level security;',f'revoke all on public.{t} from public,anon,authenticated,service_role;']
security += ["revoke all on schema app_private from public,anon,authenticated,service_role;"]
# Function grants preserve the original caller roles, never grant every root to browsers.
acl=[]
for f,raw,s in records:
    if re.match(r'grant execute on function ',s,re.I):
        targets=s.split(' to ')[0]
        names=set(re.findall(r'(?:public|app_private)\.[a-z_0-9]+',targets))
        if names and names<=fn:acl.append(raw)
# Function grants are generated using regprocedure at installation, including overloaded signatures.
def identity_signature(name):
    params=re.search(r'create\s+(?:or replace\s+)?function\s+'+re.escape(name)+r'\s*\((.*?)\)\s*returns',functions[name][2],re.I|re.S)[1]
    args=[];begin=0;depth=0;quote=False;i=0
    while i<len(params):
        c=params[i]
        if c=="'":
            if quote and params[i:i+2]=="''":i+=1
            else:quote=not quote
        elif not quote:
            if c=='(':depth+=1
            elif c==')':depth-=1
            elif c==',' and depth==0:args.append(params[begin:i]);begin=i+1
        i+=1
    if params[begin:].strip():args.append(params[begin:])
    types=[]
    for arg in args:
        arg=re.split(r'\s+default\s+|\s*=\s*',arg.strip(),maxsplit=1,flags=re.I)[0]
        arg=re.sub(r'^(?:inout|in|variadic)\s+','',arg,flags=re.I)
        if re.match(r'^out\s+',arg,re.I):continue
        types.append(arg.split(None,1)[1])
    return name+'('+','.join(types)+')'
signatures=sorted(identity_signature(name) for name in fn)
signature_array='ARRAY['+','.join("'"+sig.replace("'","''")+"'" for sig in signatures)+']::text[]'
install_guard="""do $empty_target$ begin
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname in ('public','app_private') and c.relkind in ('r','p','v','m','f','S')
 and not exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e'))
 or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='app_private' and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e'))
 or exists(select 1 from unnest(SIGNATURES) signature where to_regprocedure(signature) is not null)
 then raise exception 'standalone_requires_empty_application_database';end if;
end $empty_target$;""".replace('SIGNATURES',signature_array)
head=head.replace('INSTALL_GUARD',install_guard)
security += ["""do $acl$ declare signature text;routine oid;begin
 foreach signature in array SIGNATURES loop
 routine:=to_regprocedure(signature);
 if routine is null then raise exception 'standalone_required_routine_missing: %',signature;end if;
 if exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=routine and d.deptype='e') then raise exception 'standalone_extension_routine_collision: %',signature;end if;
 execute format('revoke all on function %s from public,anon,authenticated,service_role',routine::regprocedure);
 end loop;end $acl$;""".replace('SIGNATURES',signature_array)]
(OUT/'routine-signatures.json').write_text(json.dumps(signatures,indent=2)+'\n')

security += acl
triggers=[]
trigger_names=set()
for f,raw,s in records:
    m=re.match(r'create (?:constraint )?trigger ([a-z_0-9]+).*? on public\.([a-z_0-9]+)',s,re.I|re.S)
    drop=re.match(r'drop trigger (?:if exists )?([a-z_0-9]+) on public\.([a-z_0-9]+)',s,re.I)
    if m and m[2] in table_set and (f in selected or 'order_payment_ledger' in f or 'fulfillment_usage_ledger_foundation' in f):
        triggers.append('-- source: '+f+'\n'+raw);trigger_names.add(m[1])
    elif drop and drop[2] in table_set:triggers.append(raw)
(OUT/'triggers.sql').write_text('\n'.join(triggers)+'\n')
(OUT/'schema.sql').write_text(head+'\n'.join(pre)+'\n'+'\n'.join(core)+'\n')
(OUT/'routines.sql').write_text('\n'.join(module)+'\n')
(OUT/'security.sql').write_text('\n'.join(security)+'\n')
(OUT/'source-manifest.json').write_text(json.dumps({'sourceCommit':BASE,'tables':sorted(table_set),'publicRoots':sorted(roots),'statements':manifest},indent=2)+'\n')
print(len(table_set),'tables',len(fn),'functions')
