import {z} from 'zod';
import type {ReadyCustomerPortal} from './order-review';
import {MixedKitCartDiscoverySchema} from './mixed-kit-cart-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';

export type CustomerCheckoutMode='standard'|'mixed'|'unavailable';
const query=z.strictObject({portal:z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/).optional(),account:z.uuid().optional(),error:z.string().optional(),notice:z.string().optional()});
export function parseCustomerCheckoutQuery(value:unknown){const p=query.safeParse(value);return p.success?p.data:null;}
export function customerCheckoutReturnPath(value:unknown){
 const q=parseCustomerCheckoutQuery(value),params=new URLSearchParams();
 if(q?.portal)params.set('portal',q.portal);if(q?.account)params.set('account',q.account);
 return '/order'+(params.size?'?'+params.toString():'');
}
// Current read only. A mode never authorizes a mutation, proves stock/price
// availability, or changes how a frozen original request is recovered.
export function checkedCustomerCheckoutMode(value:unknown,portal:ReadyCustomerPortal,actor:string):CustomerCheckoutMode{
 const p=MixedKitCartDiscoverySchema.safeParse(value);
 if(!z.uuid().safeParse(actor).success||!p.success||portal.status!=='ready'||p.data.after!==null||
  p.data.account_id.toLowerCase()!==portal.account.id.toLowerCase()||p.data.actor_user_id.toLowerCase()!==actor.toLowerCase())return 'unavailable';
 if(p.data.status==='not_scoped')return 'standard';
 if(p.data.status!=='mixed_cart_context'||!equalEvidence(p.data.portal,portal.portal)||!equalEvidence(p.data.account,portal.account))return 'unavailable';
 return 'mixed';
}
