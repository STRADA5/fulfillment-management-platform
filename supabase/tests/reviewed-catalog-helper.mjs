import {randomUUID} from 'node:crypto';
// Synthetic native runner adapter only; no URL, credentials or hosted fixture.
export const catalogJson=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`;
export async function prepareReviewedCatalog(adapter,{identity,owner,account,variant,batch,terms,reference='SYNTHETIC-CATALOG-GATEWAY'}) {
 const snapshot=JSON.parse((await adapter.exec(`${identity}select public.read_fulfillment_buyer_catalog_review('${owner}','${account}','${variant}','${batch}');`)).split('\n').find(l=>l.startsWith('{')));
 const request=randomUUID(),review={reference,notes:'Fictional exact account, source, package, released lot and supplied terms reviewed',account_source_checked:true,pack_lot_checked:true,prices_checked:true};
 const sql=`select public.confirm_fulfillment_buyer_catalog('${owner}','${account}','${variant}','${batch}',${catalogJson(snapshot)},${catalogJson(terms)},${catalogJson(review)},'${request}');`;
 const form=new FormData();for(const[k,v]of Object.entries({ownerTenantId:owner,accountId:account,variantId:variant,batchId:batch,requestId:request,snapshot:JSON.stringify(snapshot),terms:JSON.stringify(terms),reference,notes:review.notes,accountSourceChecked:'yes',packLotChecked:'yes',pricesChecked:'yes',reviewed:'yes'}))form.set(k,v);
 return {snapshot,request,review,terms,sql,form};
}
