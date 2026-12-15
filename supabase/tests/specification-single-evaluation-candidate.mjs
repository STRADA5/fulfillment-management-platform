// Only called by fixed disposable loopback runners. No connection input/CLI.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateSpecificationPrototype} from './specification-single-evaluation.mjs';

export function assertSpecificationCandidateFlags(env){
 const value=env.STRADA_SPECIFICATION_CANDIDATE_CHECKS;
 assert.ok(value===undefined||value==='1','Candidate flag must be absent or exactly 1.');
 if(value==='1')for(const flag of ['STRADA_SPECIFICATION_PROTOTYPE_CHECKS','STRADA_CATALOG_PROFILE_CHECKS'])assert.notEqual(env[flag],'1','Candidate install and rollback-only baseline profiling are separate cohorts.');
 return value==='1';
}
export function candidateBodies(sql){
 const match=sql.match(/execute \$candidate\$([\s\S]*?)\$candidate\$;/);
 assert.ok(match);return validateSpecificationPrototype(match[1]);
}
const signatures=['app_private.effective_product_specification_fields(uuid,uuid)','app_private.customer_product_specification_fields(uuid,uuid)'];
const literal=s=>"'"+s.replaceAll("'","''")+"'";
const snapshot=`select jsonb_agg(to_jsonb(p) order by p.oid) as evidence from pg_catalog.pg_proc p where p.oid in(${signatures.map(s=>literal(s)+'::regprocedure').join(',')});`;
const last=r=>(Array.isArray(r)?r.findLast(v=>v.rows?.[0]?.evidence):r).rows[0].evidence;
export async function verifyAndApplySpecificationCandidate(query){
 const sql=await readFile(new URL('../proposed-specification-single-evaluation.sql',import.meta.url),'utf8');candidateBodies(sql);
 let assertions=0;const eq=(...args)=>{assert.deepEqual(...args);assertions++;};
 const baseline=last(await query(snapshot));eq(baseline.length,2);
 const expectedRefusal=`do $test$ begin
  begin execute ${literal(sql)};raise exception 'candidate_accepted_drift';
  exception when others then if sqlerrm not like 'specification_single_evaluation_predecessor_drift:%' then raise;end if;end;
 end $test$;`;
 const cases=[];
 for(const [label,drift] of [
  ...signatures.map(signature=>[signature,`do $drift$ declare d text;begin select pg_get_functiondef('${signature}'::regprocedure) into d;execute replace(d,chr(10)||'$function$',chr(10)||'-- synthetic body drift'||chr(10)||'$function$');end $drift$;`]),
  ['acl',`grant execute on function ${signatures[1]} to anon;`],
  ['volatility',`alter function ${signatures[0]} volatile;`],
  ['literal-carriage-return',`do $drift$ declare d text;begin select pg_get_functiondef('${signatures[1]}'::regprocedure) into d;execute replace(d,'customer_specification','customer_'||chr(13)||'specification');end $drift$;`],
 ]){
  // The drift plus refusal and full pre/post evidence comparison share a real
  // backend/transaction; the outer rollback restores even intentionally bad ACLs.
  const result=await query(`begin;${drift} ${snapshot} ${expectedRefusal} ${snapshot} rollback;`);
  const snapshots=result.filter(r=>r.rows?.[0]?.evidence);eq(snapshots.length,2);eq(snapshots[0].rows[0].evidence,snapshots[1].rows[0].evidence);
  eq(last(await query(snapshot)),baseline);cases.push(label);
 }
 const installed=last(await query(`begin;${sql} ${expectedRefusal} ${snapshot} rollback;`));
 eq(installed.map(p=>{const {prosrc,...meta}=p;return meta;}),baseline.map(p=>{const {prosrc,...meta}=p;return meta;}));
 for(let i=0;i<2;i++){assert.notEqual(installed[i].prosrc,baseline[i].prosrc);assertions++;}
 eq(last(await query(snapshot)),baseline);
 // Force a post-replacement metadata failure. Both replacements must roll back
 // with the failed DO, not leave the first one installed.
 const broken=sql.replace('if after_metadata is distinct from before_metadata then','if true then');
 await assert.rejects(query(broken),/specification_single_evaluation_metadata_drift/);assertions++;
 eq(last(await query(snapshot)),baseline);
 await query(sql);eq(last(await query(snapshot)),installed);
 console.log(JSON.stringify({specification_candidate:{assertions,cases,metadata_unchanged:true,atomic_refusal:true,installed_in_owned_disposable_only:true}}));
 return assertions;
}
