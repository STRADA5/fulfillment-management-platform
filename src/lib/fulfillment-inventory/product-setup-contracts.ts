import { z } from "zod";
import {InventoryCategory,ProductCategorySettings} from "./categories";
import { PackSizeSchema, packSku } from "./packs";

export const ProductClassificationSchema = z.enum(["research_only", "cosmetic", "supplement", "prescription", "compounded", "other_regulated"]);
const count = z.number().int().nonnegative().max(2147483647);
const canonicalFamilyCode = z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}$/);
const familyCode = z.string().trim().toUpperCase().pipe(canonicalFamilyCode);
/** Plain text, preserved exactly. This is not HTML/Markdown or sale approval. */
export const ProductSpecificationSchema = z.strictObject({
  text: z.string().min(2).max(4000).regex(/[^ \t\r\n]/).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$/),
  source_reference: z.string().min(1).max(160).refine(value=>value===value.trim()).regex(/^[^\x00-\x1f\x7f]*$/).optional(),
});
const money = z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/).transform(value => {
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}).pipe(count);
const scalarInput = z.object({
  tenantId: z.uuid(), requestId: z.uuid(),
  name: z.string().trim().min(2).max(120).regex(/^[^\x00-\x1f\x7f]+$/),
  familyCode, classification: ProductClassificationSchema,
  ageGate: z.enum(["required", "not-required"]), complianceSummary: z.string().trim().max(2000),
});
const packInput = z.array(z.union([
  z.strictObject({ units_per_pack: PackSizeSchema, price_cents: count }),
  z.strictObject({ units_per_pack: PackSizeSchema, inventory_only: z.literal(true) }),
])).min(1).max(5)
  .refine(packs => new Set(packs.map(pack => pack.units_per_pack)).size === packs.length);

export function parseProductDraftForm(form: FormData) {
  const fields = ["tenantId", "requestId", "name", "familyCode", "classification", "ageGate", "complianceSummary"] as const;
  const allowed = new Set<string>([...fields,"category","specificationText","specificationReference","packSize",...[1,6,10,12,100].flatMap(size=>[`price_${size}`,`saleMode_${size}`])]);
  if([...form.keys()].some(key=>!allowed.has(key)&&!key.startsWith('$ACTION_')))return null;
  const values = Object.fromEntries(fields.map(field => [field, form.getAll(field).length === 1 ? form.get(field) : null]));
  const scalar = scalarInput.safeParse(values);
  if (!scalar.success) return null;
  const specificationFields=["specificationText","specificationReference"] as const;
  if(specificationFields.some(key=>form.getAll(key).length>1||form.getAll(key).some(value=>typeof value!=="string")))return null;
  const specificationText=form.get("specificationText")??"",specificationReference=form.get("specificationReference")??"";
  const specification=specificationText!==""||specificationReference!==""
    ?ProductSpecificationSchema.safeParse({text:specificationText,...(specificationReference!==""?{source_reference:specificationReference}:{})}):null;
  if(specification&&!specification.success)return null;
  const selected = form.getAll("packSize");
  const packs = selected.map(size => {
    const parsedSize = z.enum(["1", "6", "10", "12", "100"]).safeParse(size);
    const priceFields = form.getAll(`price_${String(size)}`);
    const modes=form.getAll(`saleMode_${String(size)}`);
    if(!parsedSize.success||modes.length>1)return null;
    if(modes.length===1){
      if(modes[0]==='inventory')return priceFields.length===0?{units_per_pack:Number(parsedSize.data),inventory_only:true}:null;
      if(modes[0]!=='sale'||priceFields.length!==1||typeof priceFields[0]!=='string'||priceFields[0].trim()!==priceFields[0]||
        !/^(0|[1-9]\d{0,7})(\.\d{1,2})?$/.test(priceFields[0]))return null;
    }
    const price = money.safeParse(priceFields.length === 1 ? priceFields[0] : null);
    if(modes.length===1&&price.success&&price.data===0)return null;
    return { units_per_pack: parsedSize.success ? Number(parsedSize.data) : null, price_cents: price.success ? price.data : null };
  });
  const parsedPacks = packInput.safeParse(packs);
  if (!parsedPacks.success) return null;
  const categoryValues=form.getAll("category");
  if(categoryValues.length>1)return null;
  const category=categoryValues.length?InventoryCategory.safeParse(categoryValues[0]):null;
  if(category&&!category.success)return null;
  const value = scalar.data;
  if(parsedPacks.data.some(p=>p.units_per_pack===100)&&(value.familyCode.length>31||!category?.success||category.data!=="pharmaceuticals"))return null;
  return {
    tenantId: value.tenantId, requestId: value.requestId,
    input: {
      name: value.name, family_code: value.familyCode,
      ...(category?.success?{category:category.data}:{}),
      // Stable across retries, unique across drafts; staff need not type a URL slug.
      slug: `${value.familyCode.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}-${value.requestId}`,
      classification: value.classification, requires_age_gate: value.ageGate === "required",
      compliance_summary: value.complianceSummary,
      ...(specification?.success?{specification:specification.data}:{}),
      packs: parsedPacks.data.sort((a, b) => a.units_per_pack - b.units_per_pack),
    },
  };
}

const variant = z.object({
  variant_id: z.uuid(), sku: z.string().min(1).max(36), units_per_pack: PackSizeSchema,
  name: z.string().min(1), price_cents: count, currency: z.literal("USD"),
  status: z.enum(["active", "hidden", "archived"]),
  inventory_only: z.literal(true).optional(),
});
const validInventoryVariant=(value:z.infer<typeof variant>)=>!value.inventory_only||(value.price_cents===0&&value.status!=='active');
export const ProductDraftResultSchema = z.object({
  product_id: z.uuid(), family_code: canonicalFamilyCode, status: z.literal("draft"), replayed: z.boolean(),
  specification: ProductSpecificationSchema.optional(),
  item_settings:ProductCategorySettings.optional(),
  variants: z.array(variant.extend({ status: z.literal("hidden") }).refine(validInventoryVariant)).min(1).max(5),
}).refine(value => new Set(value.variants.map(item => item.variant_id)).size === value.variants.length)
  .refine(value => new Set(value.variants.map(item => item.units_per_pack)).size === value.variants.length)
  .refine(value => value.variants.every(item => item.sku === packSku(value.family_code, item.units_per_pack)));
export type ProductDraftResult = z.infer<typeof ProductDraftResultSchema>;
export type ProductDraftState = { error?: string; uncertain?: boolean; saved?: ProductDraftResult };
export function retainProductDraftUncertainty(previous:ProductDraftState,next:ProductDraftState):ProductDraftState {
  return previous.uncertain&&!next.saved?{...next,uncertain:true}:next;
}

export const ProductSetupSchema = z.object({
  total: count, page: z.number().int().min(1).max(1000000), page_size: z.literal(50), unclassified_product_count: count,
  products: z.array(z.object({
    item_settings:ProductCategorySettings.optional(),
    product_id: z.uuid(), name: z.string(), slug: z.string(), classification: ProductClassificationSchema,
    status: z.enum(["draft", "active", "archived"]), family_code: canonicalFamilyCode, subcategory: z.string().optional(),
    requires_age_gate: z.boolean(), compliance_summary: z.string().nullable(),
    specification: ProductSpecificationSchema.optional(),
    specification_correction:z.strictObject({version:z.number().int().min(1).max(2147483647),revision_id:z.uuid(),specification:ProductSpecificationSchema}).optional(),
    variants: z.array(variant.refine(validInventoryVariant)).max(5),
  }).refine(product => product.variants.every(item => item.sku === packSku(product.family_code, item.units_per_pack)))
    .refine(product => new Set(product.variants.map(item => item.variant_id)).size === product.variants.length)
    .refine(product => new Set(product.variants.map(item => item.units_per_pack)).size === product.variants.length)).max(50),
}).refine(value => value.total >= value.products.length)
  .refine(value => new Set(value.products.map(item => item.product_id)).size === value.products.length);
export type ProductSetup = z.infer<typeof ProductSetupSchema>;
