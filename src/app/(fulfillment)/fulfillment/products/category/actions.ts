"use server";
import {getFulfillmentSession} from "@/lib/fulfillment-operations/data";
import {CategorySaveInput,CategorySaveReceipt,type CategorySaveState} from "@/lib/fulfillment-inventory/categories";

export async function saveItemCategory(_previous:CategorySaveState,form:FormData):Promise<CategorySaveState>{
  const keys=["tenant","product","category","version","request","expectedCategoryId","taxTreatment","exemptionReference"];
  if([...form.keys()].some(k=>!keys.includes(k)&&!k.startsWith("$ACTION_"))||keys.some(k=>form.getAll(k).length!==1))return {error:"Check the category and tax treatment."};
  const raw=Object.fromEntries(keys.map(k=>[k,form.get(k)]));
  if(typeof raw.version!=="string"||!/^(0|[1-9][0-9]{0,9})$/.test(raw.version))return {error:"Reload this product before saving."};
  const parsed=CategorySaveInput.safeParse({...raw,version:Number(raw.version),expectedCategoryId:raw.expectedCategoryId||null});
  if(!parsed.success)return {error:"Choose a category and tax treatment. Exempt items need an exemption reference."};
  const input=parsed.data;
  const {client}=await getFulfillmentSession();
  let response;
  try{response=await client.rpc("save_fulfillment_item_settings",{p_tenant:input.tenant,p_product:input.product,p_category:input.category,
    p_tax_treatment:input.taxTreatment,p_exemption_reference:input.exemptionReference||null,p_expected_version:input.version,
    p_expected_category:input.expectedCategoryId,p_request:input.request});}
  catch{return {error:"Save could not be confirmed. Check or finish the same update.",uncertain:true};}
  if(response.error){
    if(response.error.code==="42501")return {error:"Active catalog management access is required."};
    if(response.error.code==="40001")return {error:"This product changed. Reload its settings before making another update."};
    if(response.error.code==="23505")return {error:"This saved request has different details. Reload the product to review its settings."};
    if(["22023","23514"].includes(response.error.code))return {error:"The category or tax treatment is unavailable. Review the product settings."};
    return {error:"Save could not be confirmed. Check or finish the same update.",uncertain:true};
  }
  const receipt=CategorySaveReceipt.safeParse(response.data);
  if(!receipt.success||receipt.data.tenant_id!==input.tenant||receipt.data.product_id!==input.product||receipt.data.category!==input.category||
    receipt.data.request_id!==input.request||receipt.data.version!==input.version+1||receipt.data.tax_treatment!==input.taxTreatment||
    receipt.data.exemption_reference!==(input.exemptionReference||null))return {error:"The save response could not be verified. Retry these same details.",uncertain:true};
  // The destination pages read dynamically. Refreshing this route here would
  // replace the version-keyed editor before its saved receipt can be shown.
  // The success view uses a full navigation to read the current product list.
  return {saved:receipt.data};
}
