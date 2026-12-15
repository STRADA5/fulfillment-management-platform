import {sectionFilter,peptideSectionsFor} from './peptide-sections';
import "server-only";
import { z } from "zod";
import {categoryFilter,type CategoryFilter} from "./categories";
import { getFulfillmentSession } from "@/lib/fulfillment-operations/data";
import { ProductSetupSchema } from "./product-setup-contracts";

export class ProductSetupUnavailable extends Error {
  reason: "missing" | "denied" | "unavailable";
  constructor(reason: "missing" | "denied" | "unavailable") {
    super("Product setup is unavailable.");
    this.reason = reason;
  }
}

export async function readProductSetup(tenantId: string, page = 1,category:CategoryFilter="all",section:string="all",search="") {
  z.uuid().parse(tenantId);
  z.number().int().min(1).max(1000000).parse(page);
  const { client } = await getFulfillmentSession();
  const requestedSection=sectionFilter(section),requestedSearch=search.trim().toLocaleLowerCase();
  const filtered=requestedSection!=="all"||requestedSearch.length>0;
  const readPage=async(p:number)=>{
    let response;
    try { response=await client.rpc("read_fulfillment_product_setup_v3",{p_tenant:tenantId,p_page:p,p_category:categoryFilter(category),p_section:"all"}); }
    catch { throw new ProductSetupUnavailable("unavailable"); }
    if(response.error){
      const code=response.error.code;
      throw new ProductSetupUnavailable(code==="42501"?"denied":["PGRST202","42883"].includes(code)?"missing":"unavailable");
    }
    const parsed=ProductSetupSchema.safeParse(response.data);
    if(!parsed.success||parsed.data.page!==p||parsed.data.products.some(product=>!product.item_settings||product.item_settings.tenant_id!==tenantId||product.item_settings.product_id!==product.product_id||(category!=="all"&&product.item_settings.category!==category)))throw new ProductSetupUnavailable("unavailable");
    return parsed.data;
  };
  const first=await readPage(filtered?1:page);
  if(!filtered)return first;
  const pageCount=Math.ceil(first.total/first.page_size);
  const rest=await Promise.all(Array.from({length:Math.max(0,pageCount-1)},(_,index)=>readPage(index+2)));
  const allProducts=[first,...rest].flatMap(result=>result.products);
  const products=allProducts.filter(product=>{
    const sectionMatch=requestedSection==="all"||peptideSectionsFor(product.name,product.subcategory).includes(requestedSection);
    const text=[product.name,product.family_code,...product.variants.map(variant=>variant.sku)].join(" ").toLocaleLowerCase();
    return sectionMatch&&(!requestedSearch||text.includes(requestedSearch));
  });
  return {...first,page,products:products.slice((page-1)*first.page_size,page*first.page_size),total:products.length};
}
