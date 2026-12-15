import 'server-only';
import type {ReadyCustomerPortal} from './order-review';
import {readMixedKitCartDiscovery} from './mixed-kit-cart';
import {checkedCustomerCheckoutMode,type CustomerCheckoutMode} from './checkout-mode-contracts';

export async function readCustomerCheckoutMode(portal:ReadyCustomerPortal,actor:string):Promise<CustomerCheckoutMode>{
 try{return checkedCustomerCheckoutMode(await readMixedKitCartDiscovery({account_id:portal.account.id}),portal,actor);}
 catch{return 'unavailable';} // Missing/uninstalled/denied/busy is NEVER not_scoped.
}
