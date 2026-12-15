import { runStockRaces } from './races.mjs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here=dirname(fileURLToPath(import.meta.url));
const name=`strada-fulfillment-synthetic-${process.pid}`;
const run=(args,input)=>{const r=spawnSync('docker',args,{input,encoding:'utf8',maxBuffer:16*1024*1024});if(r.status!==0)throw new Error(`${args.join(' ')}\n${r.stderr}\n${r.stdout}`);return r.stdout;};
const sql=(path)=>run(['exec','-i',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-X'],readFileSync(path,'utf8'));
try {
 run(['run','--rm','-d','--network','none','--name',name,'--tmpfs','/var/lib/postgresql/data','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17-alpine']);
 let ready=false;for(let i=0;i<100;i++){if(spawnSync('docker',['logs',name],{encoding:'utf8'}).stdout?.includes('PostgreSQL init process complete') && spawnSync('docker',['exec',name,'pg_isready','-U','postgres'],{stdio:'ignore'}).status===0){ready=true;break;}await new Promise(r=>setTimeout(r,100));}if(!ready)throw new Error('Synthetic local PostgreSQL did not become ready.');
 sql(join(here,'auth-shim.sql'));
 const hashes=JSON.parse(readFileSync(join(here,'..','artifact-hashes.json'),'utf8'));
 for(const [path,expected] of Object.entries(hashes)){const actual=createHash('sha256').update(readFileSync(join(here,'..',path))).digest('hex');if(actual!==expected)throw new Error(`Reviewed SQL artifact changed: ${path}`);}
 const migrations=readdirSync(join(here,'..','migrations')).filter(p=>p.endsWith('_standalone_fulfillment_extraction.sql'));
 const featureMigrations=readdirSync(join(here,'..','migrations')).filter(p=>p.endsWith('.sql')&&!p.endsWith('_standalone_fulfillment_extraction.sql')).sort();
 if(migrations.length!==1)throw new Error('Expected exactly one standalone setup migration.');
 // Prove a non-Suite database is rejected before any existing ACL can change.
 run(['exec','-i',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-X'],`create extension pgcrypto;create table public.synthetic_unrelated_records(id integer);create function public.synthetic_framework_helper() returns integer language sql as $$select 7$$;revoke all on function public.synthetic_framework_helper() from public;grant execute on function public.synthetic_framework_helper() to authenticated;`);
 const rejected=spawnSync('docker',['exec','-i',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-X'],{input:readFileSync(join(here,'..','migrations',migrations[0]),'utf8'),encoding:'utf8'});
 if(rejected.status===0||!rejected.stderr.includes('standalone_requires_empty_application_database'))throw new Error('Installer did not reject unrelated application table.');
 const preserved=run(['exec','-i',name,'psql','-U','postgres','-t','-A','-X'],`select has_function_privilege('authenticated','public.synthetic_framework_helper()','EXECUTE') and to_regclass('public.synthetic_unrelated_records') is not null and to_regclass('public.tenants') is null;`);
 if(preserved.trim()!=='t')throw new Error('Rejected installation changed existing objects or ACLs.');
 run(['exec','-i',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-X'],'drop table public.synthetic_unrelated_records;');
 sql(join(here,'..','migrations',migrations[0]));
 for(const migration of featureMigrations) sql(join(here,'..','migrations',migration));
 const helper=run(['exec','-i',name,'psql','-U','postgres','-t','-A','-X'],`select has_function_privilege('authenticated','public.synthetic_framework_helper()','EXECUTE') and not has_function_privilege('anon','public.synthetic_framework_helper()','EXECUTE') and has_function_privilege('anon','public.digest(text,text)','EXECUTE');`);
 if(helper.trim()!=='t')throw new Error('Installation changed unrelated helper or extension function ACL.');
 console.log('Installer preservation: unrelated table rejected before DDL; unrelated helper and pgcrypto ACL preserved (4 checks).');
 sql(join(here,'assertions.sql'));
 let assertions=4;
 for(const f of ['provider-access','fulfillment_locations_and_sku_mappings','fulfillment_online_pos','fulfillment_payment_hardware','fulfillment_workspace_settings','fulfillment_dashboard_actions','fulfillment_access_management','fulfillment_external_provider_readiness','customer-ordering','product-pack-identity','product-specifications','product-pack-receiving','package-quality','repack-preview','package-repack','repack-work','repack-work-completion','repack-work-exception','repack-reconciliation-preview','repack-reconciliation','repack-parent-safety','repack-output-quality','standalone-isolation']){
  const out=sql(join(here,`${f}.sql`));const n=(out.match(/ok: /g)||[]).length;assertions+=n;console.log(`${f}: ${n} assertions passed`);
 }
 assertions+=await runStockRaces(name,here);
 console.log(`Disposable PostgreSQL17: ${assertions} assertions passed; no network, published ports or persistent volume.`);
}finally{spawnSync('docker',['rm','-f',name],{stdio:'ignore'});}
