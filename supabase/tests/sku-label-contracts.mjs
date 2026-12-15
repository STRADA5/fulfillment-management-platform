import assert from 'node:assert/strict';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
export async function runSkuLabelContracts(adapter) {
 // Existing runner-owned packing clone only; never accepts a target/URL.
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002';
 const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{')));
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;};
 const state=()=>scalar(`select jsonb_build_array((select count(*) from public.fulfillment_access_request_receipts),
  (select jsonb_agg(jsonb_build_object('id',id,'available',quantity_available) order by id) from public.batches),
  (select count(*) from public.fulfillment_stock_ledger),(select count(*) from app_private.fulfillment_packing_events));`);
 const before=await state();
 const {readSkuLabels}=loadProduction('lib/fulfillment-inventory/sku-labels.ts',{'@/lib/fulfillment-operations/data':{getFulfillmentSession:async()=>({client:{rpc:async(name,args)=>{
  eq(name,'read_fulfillment_product_setup');eq(args.p_tenant,owner);eq(args.p_page,1);
  return {data:parse(await adapter.exec(`${identity(actor)}select public.read_fulfillment_product_setup('${owner}',1);`))};
 }}})}});
 const result=await readSkuLabels(owner);eq(result.owner_tenant_id,owner);eq(result.labels.length,4);
 for(const label of result.labels){eq(label.barcode.payload,label.sku);eq(label.price_cents,undefined);eq(label.quantity_available,undefined);}
 eq(await state(),before,'label read/encoding has no request, packing, stock or ledger writes');
 const denied=await adapter.spawnSql(`${identity(buyer)}select public.read_fulfillment_product_setup('${owner}',1);`).done;eq(denied.status,1);assert.match(denied.stderr,/42501/);checks++;
 console.log(`SKU labels: ${checks} real scoped-read/no-write assertions passed.`);return checks;
}
