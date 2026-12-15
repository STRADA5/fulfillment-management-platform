/** An explicit company is never replaced with another authorized workspace. */
export function selectPosWorkspace<T extends {client_tenant_id:string}>(clients:readonly T[],requested:unknown):T|undefined{
 if(requested===undefined)return clients.length===1?clients[0]:undefined;
 if(typeof requested!=='string')return undefined;
 const matches=clients.filter(c=>c.client_tenant_id===requested);
 return matches.length===1?matches[0]:undefined;
}
