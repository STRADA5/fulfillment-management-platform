"use server";

import { revalidatePath } from "next/cache";
import { getFulfillmentSession } from "@/lib/fulfillment-operations/data";
import {defaultTaxTreatment} from "@/lib/fulfillment-inventory/categories";
import { packSku } from "@/lib/fulfillment-inventory/packs";
import { equalEvidence } from "@/lib/fulfillment-inventory/repack-work-contracts";
import { parseProductDraftForm, ProductDraftResultSchema, type ProductDraftState } from "@/lib/fulfillment-inventory/product-setup-contracts";

export async function createProductDraftAction(_previous: ProductDraftState, form: FormData): Promise<ProductDraftState> {
  const input = parseProductDraftForm(form);
  if (!input) return { error: "Check product details, any full specification/source reference, and each selected pack: choose for sale with a supplied price, or inventory only without any price." };
  const { client } = await getFulfillmentSession();
  let response;
  try { response = await client.rpc("create_fulfillment_product_draft", { p_tenant: input.tenantId, p_data: input.input, p_request: input.requestId }); }
  catch { return { error: "Could not confirm the save. Retry the same details, or review saved products before starting over.", uncertain: true }; }
  if (response.error) {
    if (["PGRST202", "42883"].includes(response.error.code)) return { error: "Product setup is not installed. A separately approved database update is required." };
    if (response.error.code === "42501") return { error: "Your account needs active fulfillment catalog management access for this business." };
    if (response.error.code === "23505") return { error: "This product code, SKU or retry key is already in use. Review saved products before changing the code or starting over." };
    if(response.error.code==="22023")return {error:"The database rejected these product details. Check the full specification and selected packs; a separately approved product-setup update may be required. No shorter replacement was submitted."};
    return { error: "Could not confirm the save. Retry the same details, or review saved products before starting over.", uncertain: true };
  }
  const parsed = ProductDraftResultSchema.safeParse(response.data);
  const saved = parsed.success ? parsed.data : null;
  if (!saved || (input.input.category && (saved.item_settings?.category!==input.input.category || saved.item_settings?.tenant_id!==input.tenantId || saved.item_settings?.product_id!==saved.product_id || saved.item_settings?.version!==1 || saved.item_settings?.tax_treatment!==defaultTaxTreatment(input.input.category) || saved.item_settings?.exemption_reference!==null)) || !equalEvidence(saved.specification??null,input.input.specification??null) || saved.family_code !== input.input.family_code || saved.variants.length !== input.input.packs.length ||
    !input.input.packs.every(pack => saved.variants.some(item => item.units_per_pack === pack.units_per_pack &&
      item.sku === packSku(input.input.family_code, pack.units_per_pack) &&
      ('inventory_only' in pack?item.inventory_only===true&&item.price_cents===0:!item.inventory_only&&item.price_cents===pack.price_cents)))) {
    return { error: "The save response could not be verified. Retry the same details to confirm it; do not create a second product.", uncertain: true };
  }
  revalidatePath("/fulfillment/products");
  return { saved };
}
