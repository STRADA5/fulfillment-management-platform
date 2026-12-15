export function inventoryNavigation({tenant,provider,clientView}:{tenant?:string;provider?:string;clientView:boolean}){
 const query=tenant?`?client=${encodeURIComponent(tenant)}`:'';
 return [
  {label:'Stock',href:provider?`/fulfillment/inventory?provider=${encodeURIComponent(provider)}`:tenant?`/fulfillment/${encodeURIComponent(tenant)}/inventory`:'/fulfillment/inventory'},
  {label:'Products',href:`/fulfillment/products${query}`},
  {label:'Selling prices',href:`/fulfillment/prices${query}`},
  ...(clientView?[{label:'Strada Inventory',href:`/fulfillment/purchasing${query}`}]:provider?[]:[{label:'Purchasing',href:`/fulfillment/purchasing${query}`}]),
 ];
}
export function isInventoryPath(path:string){return /\/inventory(?:\/|$)/.test(path)||['/fulfillment/products','/fulfillment/prices','/fulfillment/pricing','/fulfillment/purchasing','/fulfillment/receiving','/fulfillment/quality'].some(p=>path===p||path.startsWith(p+'/'));}
