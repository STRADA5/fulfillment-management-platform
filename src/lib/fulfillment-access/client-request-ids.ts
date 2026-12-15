import 'server-only';
import {createHash} from 'node:crypto';
import {z} from 'zod';

// Match the database's stable PostgreSQL UUID for its nested pricing request.
// This identifier is an idempotency key, not a credential or an identity grant.
export function clientPricingRequestId(request:string){
 const canonical=z.uuid().parse(request).toLowerCase();
 const hex=createHash('md5').update(`${canonical}:supplier-prices`,'utf8').digest('hex');
 return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
