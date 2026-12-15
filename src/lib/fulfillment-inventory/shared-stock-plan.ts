// Internal planning only. Callers must resolve the scope, current quality and
// repack authority from locked database records, never from a shopper payload.
export const sharedPackSizes = [1, 6, 10, 12, 100] as const;
export type SharedPackSize = typeof sharedPackSizes[number];

export type SharedStockScope = {
  ownerId: string;
  custodianId: string | null;
  locationId: string;
  // Exact reviewed contents (including strength and container), not a family name.
  contentId: string;
};

export type SharedStockSource = SharedStockScope & {
  batchId: string;
  batchUpdatedAt: string;
  balanceId: string;
  balanceVersion: number;
  receiptId: string;
  variantId: string;
  sku: string;
  supplierLot: string;
  expiresOn: string | null;
  unitsPerPackage: SharedPackSize;
  // Both quantities are in physical packages and already reflect canonical
  // stock deductions. The planner never subtracts old reservations twice.
  batchAvailablePackages: number;
  balancePackages: number;
  available: boolean;
  qualityReleaseId: string | null;
  repackPermitted: boolean;
  soleSourceBalance: boolean;
  hasActiveReservation: boolean;
};

export type SharedStockSnapshot = {
  scope: SharedStockScope;
  asOfDate: string;
  sources: readonly SharedStockSource[];
  // Registered target packs within this same scope; not price/order approval.
  targets: readonly { size: SharedPackSize; variantId: string; sku: string }[];
};
export type SharedStockDemand = { size: SharedPackSize; packages: number };
export type SharedStockViews = Record<Exclude<SharedPackSize,100>, number> & {100?:number};

const isPackSize = (value: number): value is SharedPackSize => sharedPackSizes.some(size => size === value);
const isCount = (value: number) => Number.isSafeInteger(value) && value >= 0;
const isKey = (value: string) => typeof value === "string" && value.trim().length > 0;
const textOrder = (left: string, right: string) => left === right ? 0 : left < right ? -1 : 1;
function isCalendarDate(value: string) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}
function checked(value: number) {
  if (!isCount(value)) throw new RangeError("shared_stock_quantity_out_of_range");
  return value;
}
function sameScope(a: SharedStockScope, b: SharedStockScope) {
  return a.ownerId === b.ownerId && a.custodianId === b.custodianId && a.locationId === b.locationId && a.contentId === b.contentId;
}
function views(units: number, includeHundred=false): SharedStockViews {
  return {1: units, 6: Math.floor(units / 6), 10: Math.floor(units / 10), 12: Math.floor(units / 12),...(includeHundred?{100:Math.floor(units/100)}:{})};
}

function eligibleSources(snapshot: SharedStockSnapshot) {
  const { scope, asOfDate } = snapshot;
  if (!isCalendarDate(asOfDate) || !isKey(scope.ownerId) || !isKey(scope.locationId) ||
      !isKey(scope.contentId) || (scope.custodianId !== null && !isKey(scope.custodianId))) {
    throw new TypeError("shared_stock_invalid_scope");
  }
  const batches = new Set<string>();
  const balances = new Set<string>();
  return snapshot.sources.filter(source => {
    if (!sameScope(source, scope)) return false;
    if (!isKey(source.batchId) || !isKey(source.batchUpdatedAt) || !isKey(source.balanceId) ||
        !isKey(source.receiptId) || !isKey(source.variantId) || !isKey(source.sku) ||
        !isPackSize(source.unitsPerPackage) || !isCount(source.batchAvailablePackages) || !isCount(source.balancePackages) ||
        !isCount(source.balanceVersion) || source.balanceVersion === 0 ||
        batches.has(source.batchId) || balances.has(source.balanceId)) {
      throw new TypeError("shared_stock_invalid_source");
    }
    batches.add(source.batchId);
    balances.add(source.balanceId);
    return source.available === true && source.repackPermitted === true && source.soleSourceBalance === true &&
      source.hasActiveReservation === false && source.qualityReleaseId !== null && isKey(source.qualityReleaseId) &&
      isKey(source.supplierLot) && source.expiresOn !== null && isCalendarDate(source.expiresOn) &&
      source.expiresOn > asOfDate && source.batchAvailablePackages > 0 &&
      source.batchAvailablePackages === source.balancePackages;
  }).sort((a, b) => textOrder(a.expiresOn!, b.expiresOn!) || textOrder(a.batchId, b.batchId));
}

/** Four alternatives over one pool, not independent sellable package balances. */
export function previewSharedStockCapacity(snapshot: SharedStockSnapshot): SharedStockViews {
  return views(eligibleSources(snapshot).reduce((sum, source) => checked(sum + checked(source.balancePackages * source.unitsPerPackage)), 0),snapshot.targets.some(t=>t.size===100));
}

export type SharedStockPlanSource = {
  batchId: string;
  batchUpdatedAt: string;
  balanceId: string;
  balanceVersion: number;
  receiptId: string;
  variantId: string;
  sku: string;
  supplierLot: string;
  expiresOn: string;
  qualityReleaseId: string;
  unitsPerPackage: SharedPackSize;
  packagesToHold: number;
  packagesToOpen: number;
  unitsForDemand: number;
  remainderUnitsFromOpenedPackages: number;
};

type PlanResult =
  | { kind: "insufficient_stock"; available: SharedStockViews; requestedUnits: number }
  | { kind: "unregistered_package"; size: SharedPackSize }
  | {
      kind: "plan";
      scope: SharedStockScope;
      asOfDate: string;
      sources: SharedStockPlanSource[];
      outputs: { size: SharedPackSize; packages: number; variantId: string; sku: string }[];
      remainderSingleTarget: { variantId: string; sku: string } | null;
      requestedUnits: number;
      remainderUnitsFromOpenedPackages: number;
      availableBefore: SharedStockViews;
      availableWhileHeld: SharedStockViews;
      // Projection only. Not released or available to a customer.
      projectedAfterReviewedRepack: SharedStockViews;
    };

/**
 * Plan the input hold and eventual outputs without writing anything. Current
 * repack safety holds the whole selected batch, even when only some packages
 * are needed. Untouched packages and leftovers aren't promised during the hold.
 */
export function planSharedStockReservation(snapshot: SharedStockSnapshot, demand: readonly SharedStockDemand[]): PlanResult {
  const sources = eligibleSources(snapshot);
  const total = sources.reduce((sum, source) => checked(sum + checked(source.balancePackages * source.unitsPerPackage)), 0);
  const targets = new Map<SharedPackSize, SharedStockSnapshot["targets"][number]>();
  const targetVariants = new Set<string>();
  const targetSkus = new Set<string>();
  for (const target of snapshot.targets) {
    if (!isPackSize(target.size) || !isKey(target.variantId) || !isKey(target.sku) ||
        targets.has(target.size) || targetVariants.has(target.variantId) || targetSkus.has(target.sku)) {
      throw new TypeError("shared_stock_invalid_target_registry");
    }
    targets.set(target.size, target);
    targetVariants.add(target.variantId);
    targetSkus.add(target.sku);
  }
  if (demand.length === 0) throw new TypeError("shared_stock_empty_demand");
  const counts = new Map<SharedPackSize, number>();
  let requestedUnits = 0;
  for (const { size, packages } of demand) {
    if (!isPackSize(size) || !isCount(packages) || packages === 0) throw new TypeError("shared_stock_invalid_demand");
    counts.set(size, checked((counts.get(size) ?? 0) + packages));
    requestedUnits = checked(requestedUnits + checked(size * packages));
  }
  const outputs: Extract<PlanResult, { kind: "plan" }>["outputs"] = [];
  for (const size of sharedPackSizes) {
    const packages = counts.get(size);
    if (packages === undefined) continue;
    const target = targets.get(size);
    if (!target) return {kind: "unregistered_package", size};
    outputs.push({size, packages, variantId: target.variantId, sku: target.sku});
  }
  if (requestedUnits > total) return {kind: "insufficient_stock", available: views(total,targets.has(100)), requestedUnits};

  let outstanding = requestedUnits;
  let unitsHeld = 0;
  let remainder = 0;
  const plan: SharedStockPlanSource[] = [];
  for (const source of sources) {
    if (outstanding === 0) break;
    const batchUnits = checked(source.balancePackages * source.unitsPerPackage);
    const unitsForDemand = Math.min(outstanding, batchUnits);
    const packagesToOpen = Math.ceil(unitsForDemand / source.unitsPerPackage);
    const extra = packagesToOpen * source.unitsPerPackage - unitsForDemand;
    plan.push({
      batchId: source.batchId, batchUpdatedAt: source.batchUpdatedAt, balanceId: source.balanceId,
      balanceVersion: source.balanceVersion, receiptId: source.receiptId,
      variantId: source.variantId, sku: source.sku, supplierLot: source.supplierLot,
      expiresOn: source.expiresOn!, qualityReleaseId: source.qualityReleaseId!,
      unitsPerPackage: source.unitsPerPackage, packagesToHold: source.balancePackages, packagesToOpen,
      unitsForDemand, remainderUnitsFromOpenedPackages: extra,
    });
    outstanding -= unitsForDemand;
    unitsHeld = checked(unitsHeld + batchUnits);
    remainder = checked(remainder + extra);
  }
  const singles = remainder > 0 ? targets.get(1) : null;
  if (remainder > 0 && !singles) return {kind: "unregistered_package", size: 1};
  return {
    kind: "plan", scope: {...snapshot.scope}, asOfDate: snapshot.asOfDate, sources: plan, outputs,
    remainderSingleTarget: singles ? {variantId: singles.variantId, sku: singles.sku} : null,
    requestedUnits, remainderUnitsFromOpenedPackages: remainder,
    availableBefore: views(total,targets.has(100)), availableWhileHeld: views(total - unitsHeld,targets.has(100)),
    projectedAfterReviewedRepack: views(total - requestedUnits,targets.has(100)),
  };
}
