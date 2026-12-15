'use server';
import {revalidatePath} from 'next/cache';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {CostEdit,CostEditReceipt,type CostEditState} from '@/lib/fulfillment-pricing/contracts';
import {parseWorksheetMoney,calculateWorksheetPrices} from '@/lib/fulfillment-pricing/worksheet';
export async function savePricingCostAction(_previous:CostEditState,form:FormData):Promise<CostEditState>{
 const names=['ownerTenantId','rowId','requestId','expectedVersion','sourceCode','name','specification','sourcePackCount','actualCost'];
 if([...form.keys()].some(k=>!names.includes(k)&&!k.startsWith('$ACTION_'))||names.some(k=>form.getAll(k).length!==1||typeof form.get(k)!=='string'))return {error:'Check the cost fields. Nothing was saved.'};
 const version=form.get('expectedVersion') as string,pack=form.get('sourcePackCount') as string;
 if(!/^(0|[1-9]\d{0,9})$/.test(version)||(pack!==''&&!/^[1-9]\d{0,5}$/.test(pack)))return {error:'Check the cost fields. Nothing was saved.'};
 const edit=CostEdit.safeParse({ownerTenantId:form.get('ownerTenantId'),rowId:form.get('rowId'),requestId:form.get('requestId'),
  expectedVersion:Number(version),sourceCode:form.get('sourceCode'),name:form.get('name'),specification:form.get('specification'),
  sourcePackCount:pack===''?null:Number(pack),actualCostCents:parseWorksheetMoney(form.get('actualCost'))});
 if(!edit.success)return {error:'Check the cost fields. Nothing was saved.'};
 const v=edit.data,{client,user}=await getFulfillmentAccessSession();
 try{
  const result=await client.rpc('save_fulfillment_pricing_cost',{p_owner:v.ownerTenantId,p_row:v.rowId,p_version:v.expectedVersion,p_request:v.requestId,
   p_edit:{source_code:v.sourceCode,name:v.name,specification:v.specification,source_pack_count:v.sourcePackCount,actual_cost_cents:v.actualCostCents}});
  if(result.error)return result.error.code==='40001'?{stale:true,error:'This item changed or is busy. Reload before editing.'}:
   ['42501','22023','23505','23514'].includes(result.error.code??'')?{error:'The cost could not be saved. Check access and the product code.'}:
    {uncertain:true,error:'Save not confirmed. Retry the same cost save.'};
  const proof=CostEditReceipt.safeParse(result.data);
  if(!proof.success||proof.data.owner_tenant_id!==v.ownerTenantId||proof.data.request_id!==v.requestId||proof.data.actor_user_id!==user.id||
   proof.data.row.id!==v.rowId||proof.data.row.version!==v.expectedVersion+1||proof.data.row.actual_cost_cents!==v.actualCostCents||
   proof.data.row.source_code!==v.sourceCode||proof.data.row.name!==v.name||proof.data.row.specification!==v.specification||
   proof.data.row.source_pack_count!==v.sourcePackCount||JSON.stringify(proof.data.row.draft_prices)!==JSON.stringify(calculateWorksheetPrices(v.actualCostCents,v.sourcePackCount)))
    return {uncertain:true,error:'Save not confirmed. Retry the same cost save.'};
  revalidatePath('/fulfillment/pricing');return {saved:proof.data};
 }catch{return {uncertain:true,error:'Save not confirmed. Retry the same cost save.'};}
}
