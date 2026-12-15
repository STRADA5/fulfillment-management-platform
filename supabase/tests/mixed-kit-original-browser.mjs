import assert from 'node:assert/strict';
import {selectCapacityVariants} from './mixed-kit-selected-capacity.mjs';
export function assertOriginalBrowserFlags(env){
 if(env.STRADA_ORIGINAL_BROWSER_CHECKS!=='1')return;
 for(const key of ['STRADA_LONG_SPEC_CHECKS','STRADA_POSTGREST_CHECKS','STRADA_POSTGREST_BROWSER'])assert.equal(env[key],'1','Original-browser acceptance requires isolated long-spec HTTP/browser checks.');
 for(const key of ['STRADA_SELECTED_CAPACITY_CHECKS','STRADA_CATALOG_SCALE_CHECKS','STRADA_LARGE_BROWSER_CHECKS','STRADA_SELECTED_BROWSER_CHECKS'])assert.notEqual(env[key],'1','Original-browser acceptance has its own canonical110-choice corpus.');
}
export function selectOriginalBrowserKits(items){
 assert.equal(items.length,110);assert.equal(new Set(items.map(it=>it.variant_id)).size,52);return selectCapacityVariants(items,50);
}
