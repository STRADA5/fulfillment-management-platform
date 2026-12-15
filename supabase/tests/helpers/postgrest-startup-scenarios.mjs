import assert from 'node:assert/strict';
export const startupProposalFiles=Object.freeze([
 'proposed-mixed-kit-minimum-evaluator.sql','proposed-mixed-kit-account-context.sql','proposed-mixed-kit-policy-binding.sql',
 'proposed-mixed-kit-order-gateway.sql','proposed-mixed-kit-order-api.sql','proposed-mixed-kit-cart-discovery.sql',
 'proposed-mixed-kit-staff-reads.sql','proposed-mixed-kit-staff-writes.sql'
]);
// Different fixed diagnostic cases, never retry-until-green or a target option.
export const startupScenarios=Object.freeze([
 Object.freeze({name:'staged',stages:Object.freeze(['empty','installed','proposals'])}),
 Object.freeze({name:'full_first',stages:Object.freeze(['proposals'])})
]);
export function assertStartupResults(results){
 assert.deepEqual(results.map(v=>`${v.scenario}/${v.stage}`),startupScenarios.flatMap(v=>v.stages.map(stage=>`${v.name}/${stage}`)));
 assert.ok(results.every(v=>v.ready===true),'One or more schema startup cases failed; inspect the preserved diagnostic.');
}
export function localStartupSettings(databasePort,httpPort,password,secret){
 for(const port of [databasePort,httpPort])assert.ok(Number.isInteger(port)&&port>0&&port<=65535);
 assert.notEqual(databasePort,httpPort);assert.match(password,/^[a-f0-9]{64}$/);assert.match(secret,/^[a-f0-9]{96}$/);
 return {PGRST_DB_URI:`postgresql://strada_startup_authenticator:${password}@127.0.0.1:${databasePort}/postgres`,
  PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_DB_EXTRA_SEARCH_PATH:'',PGRST_DB_CONFIG:'false',PGRST_DB_POOL:'4',
  PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(httpPort),PGRST_JWT_SECRET:secret,PGRST_JWT_AUD:'authenticated',PGRST_JWT_ROLE_CLAIM_KEY:'$.role',PGRST_LOG_LEVEL:'info'};
}
