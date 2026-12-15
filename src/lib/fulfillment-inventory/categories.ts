import { z } from "zod";

/** Merchandising groups, independent of regulatory classification and tax exemptions. */
export const InventoryCategory = z.enum(["peptides", "cartridges", "medical-supplies", "cosmetics", "vitamins-supplements", "pharmaceuticals", "tests"]);
export type InventoryCategory = z.infer<typeof InventoryCategory>;
export const INVENTORY_CATEGORIES: ReadonlyArray<{ value: InventoryCategory; label: string }> = [
  { value: "peptides", label: "Peptides" },
  { value: "cartridges", label: "Cartridges" },
  { value: "medical-supplies", label: "Medical Supplies" },
  { value: "cosmetics", label: "Cosmetics" },
  { value: "vitamins-supplements", label: "Vitamins & Supplements" },
  { value: "pharmaceuticals", label: "Pharmaceutical" },
  { value: "tests", label: "Tests" },
];
export type CategoryFilter = InventoryCategory | "all";
export function categoryFilter(value: unknown): CategoryFilter {
  const parsed = InventoryCategory.safeParse(value);
  return parsed.success ? parsed.data : "all";
}
export function categoryLabel(value: unknown): string {
  return INVENTORY_CATEGORIES.find(item => item.value === value)?.label ?? "Uncategorized";
}
export const TaxTreatment = z.enum(["review", "taxable", "exempt"]);
export function defaultTaxTreatment(category: InventoryCategory): z.infer<typeof TaxTreatment> {
  return category === "medical-supplies" || category === "cosmetics" ? "taxable" : "review";
}
export const ProductCategorySettings = z.object({
  tenant_id: z.uuid(), product_id: z.uuid(), category: InventoryCategory.nullable(),
  category_id: z.uuid().nullable(),
  version: z.number().int().nonnegative().max(2147483646),
  tax_treatment: TaxTreatment, exemption_reference: z.string().min(1).max(200).nullable(),
}).refine(v => v.tax_treatment === "exempt" ? !!v.exemption_reference : v.exemption_reference === null);
export const CategorySaveInput = z.strictObject({
  tenant: z.uuid(), product: z.uuid(), category: InventoryCategory,
  version: z.number().int().nonnegative().max(2147483645), request: z.uuid(),
  expectedCategoryId:z.uuid().nullable(),
  taxTreatment: TaxTreatment, exemptionReference: z.string().trim().max(200).regex(/^[^\x00-\x1f\x7f]*$/),
}).refine(v => v.taxTreatment === "exempt" ? v.exemptionReference.length > 0 : v.exemptionReference === "");
export const CategorySaveReceipt = ProductCategorySettings.safeExtend({request_id:z.uuid()});
export type CategorySaveState = {saved?:z.infer<typeof CategorySaveReceipt>; error?:string; uncertain?:boolean};
