import 'server-only';
import {createHash} from 'node:crypto';

// A stable address label, never an access credential. The authenticated RPC
// still checks authority and atomically enforces global code uniqueness.
export function generatedClientWorkspaceCode(provider:string,company:string,ownerEmail:string){
 const canonical=company.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
 const prefix=canonical.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,38).replace(/-+$/,'')||'client';
 const suffix=createHash('sha256').update(JSON.stringify([provider,canonical,ownerEmail.trim().toLowerCase()])).digest('hex').slice(0,24);
 return `${prefix}-${suffix}`;
}
