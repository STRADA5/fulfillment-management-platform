// Navigation only. Neither an owner nor a request UUID grants read authority.
export function catalogRecoveryUrl(owner:string,request?:string) {
 const query=new URLSearchParams({client:owner});
 if(request!==undefined)query.set('request',request);
 return `/fulfillment/buyers/catalog/recovery?${query}`;
}
