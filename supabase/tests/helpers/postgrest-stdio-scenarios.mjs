// Fixed observation order, not a retry policy or a production output setting.
import assert from 'node:assert/strict';
export const stdioStartupCases=Object.freeze([
 Object.freeze({name:'pipe-first',mode:'pipe'}),
 Object.freeze({name:'file-middle',mode:'file'}),
 Object.freeze({name:'pipe-last',mode:'pipe'}),
]);
export function diagnosticStdio(mode,fileDescriptor){
 if(mode==='pipe'){assert.equal(fileDescriptor,undefined);return ['ignore','pipe','pipe'];}
 assert.equal(mode,'file');assert.ok(Number.isSafeInteger(fileDescriptor)&&fileDescriptor>=3);
 return ['ignore',fileDescriptor,fileDescriptor];
}
export function assertStdioDiagnosticResults(results){
 assert.deepEqual(results.map(r=>[r.name,r.mode]),stdioStartupCases.map(r=>[r.name,r.mode]));
 for(const row of results){
  assert.equal(row.ready,true);assert.equal(row.http_status,200);assert.equal(row.rest_exit_before_stop,null);
  assert.equal(row.db_healthy,true);assert.equal(row.cleanup_complete,true);assert.equal(row.baseline_preserved,true);
  assert.equal(row.root_removed,true);assert.equal(row.stdio_closed,true);assert.equal(row.error,undefined);
 }
}
