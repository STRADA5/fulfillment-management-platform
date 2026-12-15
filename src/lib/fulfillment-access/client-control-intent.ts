import {ClientControlInput} from './client-control-contracts';
// Deterministic reviewed intent shared with the browser; no I/O or secrets.
function ordered(value:unknown):unknown{
 if(Array.isArray(value))return value.map(ordered);
 if(value!==null&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b,'en')).map(([key,item])=>[key,ordered(item)]));
 return value;
}
export function clientControlIntent(input:unknown){return JSON.stringify(ordered(ClientControlInput.parse(input)));}
