// Explicit Windows I/O-backend hypothesis only; never a production default.
import assert from 'node:assert/strict';
const native=()=>Object.freeze(['+RTS','--io-manager=native','-RTS']);
export const runtimeStartupCases=Object.freeze([
 Object.freeze({name:'native-first',mode:'pipe',args:native()}),
 Object.freeze({name:'default-control',mode:'pipe',args:Object.freeze([])}),
 Object.freeze({name:'native-last',mode:'pipe',args:native()}),
]);
export function assertRuntimeDiagnosticResults(results){
 assert.deepEqual(results.map(r=>[r.name,r.mode,r.args]),runtimeStartupCases.map(r=>[r.name,r.mode,[...r.args]]));
 for(const row of results){
  assert.equal(row.ready,true);assert.equal(row.http_status,200);assert.equal(row.rest_exit_before_stop,null);
  assert.equal(row.db_healthy,true);assert.equal(row.cleanup_complete,true);assert.equal(row.baseline_preserved,true);
  assert.equal(row.root_removed,true);assert.equal(row.stdio_closed,true);assert.equal(row.error,undefined);
 }
}
