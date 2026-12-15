import { z } from "zod";

/** A stock unit is one sellable package, not one item inside that package. */
export const PACK_SIZES = Object.freeze([1, 6, 10, 12, 100] as const);
export type PackSize = (typeof PACK_SIZES)[number];
export const PackSizeSchema = z.union([z.literal(1), z.literal(6), z.literal(10), z.literal(12), z.literal(100)]);
const MAX_COUNT = 2147483647;
const PackageCountSchema = z.number().int().positive().max(MAX_COUNT);

export function packLabel(unitsPerPack: PackSize): string {
  const size = PackSizeSchema.parse(unitsPerPack);
  return size === 1 ? "Single" : size === 100 ? "Box of 100" : `Kit of ${size}`;
}

/** Internal identifiers only. These are not assigned UPCs/GTINs or barcode artwork. */
export function packSku(familyCode: string, unitsPerPack: PackSize): string {
  const family = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}$/).parse(familyCode);
  const size = PackSizeSchema.parse(unitsPerPack);
  if(size===100&&family.length>31)throw new Error("Product code is too long for a box-of-100 SKU.");
  return `${family}-${size === 1 ? "S1" : `K${size}`}`;
}

/** Manual quantity entry must not treat blanks, decimals or scientific notation as counts. */
export function parsePackageCount(value: unknown): number | null {
  if (typeof value !== "string" || !/^[1-9]\d{0,9}$/.test(value.trim())) return null;
  const result = PackageCountSchema.safeParse(Number(value.trim()));
  return result.success ? result.data : null;
}

const RepackInputSchema = z.strictObject({
  // Aggregated counts of one compatible product/lot/source, never arbitrary mixed products.
  sources: z.array(z.strictObject({
    unitsPerPack: PackSizeSchema,
    packageCount: PackageCountSchema,
  })).min(1).max(PACK_SIZES.length).refine(
    sources => new Set(sources.map(source => source.unitsPerPack)).size === sources.length,
    "Combine duplicate source pack sizes before reviewing the conversion.",
  ),
  targetUnitsPerPack: PackSizeSchema,
  targetPackageCount: PackageCountSchema.optional(),
});

export type RepackInput = z.input<typeof RepackInputSchema>;
export type RepackPlan = {
  sourcePackageCount: number;
  inputItemCount: number;
  targetUnitsPerPack: PackSize;
  targetPackageCount: number;
  leftoverSingles: number;
  outputItemCount: number;
};

/**
 * Pure review arithmetic, NOT an inventory mutation or authority to repack.
 * A future database transaction must re-read and lock every source, verify actor,
 * owner/custodian/location, common product/lot/expiry and holds, exclude reserved
 * stock, check versions, and commit consumption/outputs/audit/idempotency together.
 * Never present this plan as a saved inventory adjustment.
 */
export function planRepack(input: RepackInput): RepackPlan {
  const request = RepackInputSchema.parse(input);
  let sourcePackageCount = 0;
  let inputItemCount = 0;
  for (const source of request.sources) {
    sourcePackageCount += source.packageCount;
    inputItemCount += source.packageCount * source.unitsPerPack;
    // Keep review arithmetic within the existing database's integer counters.
    if (sourcePackageCount > MAX_COUNT || inputItemCount > MAX_COUNT) {
      throw new RangeError("The conversion is too large. Split it into smaller reviewed conversions.");
    }
  }
  const targetPackageCount = request.targetPackageCount ?? Math.floor(inputItemCount / request.targetUnitsPerPack);
  if (targetPackageCount < 1 || targetPackageCount * request.targetUnitsPerPack > inputItemCount) {
    throw new RangeError("Not enough items for the selected kits. Add eligible stock or choose a smaller quantity.");
  }
  if (request.targetUnitsPerPack === 1 && targetPackageCount !== inputItemCount) {
    throw new RangeError("Splitting into singles must account for every item. Select fewer source packages instead.");
  }
  const leftoverSingles = inputItemCount - targetPackageCount * request.targetUnitsPerPack;
  return {
    sourcePackageCount,
    inputItemCount,
    targetUnitsPerPack: request.targetUnitsPerPack,
    targetPackageCount,
    leftoverSingles,
    outputItemCount: inputItemCount,
  };
}
