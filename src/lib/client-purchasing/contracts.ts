import { z } from "zod";

const id = z.uuid();
const count = z.number().int().min(0).max(2147483647);
const pack = z.union([z.literal(1), z.literal(6), z.literal(10), z.literal(12)]);
export const SupplierConnection = z.strictObject({
  id, supplier_id: id, supplier_name: z.string().min(1), account_id: id, account_name: z.string().min(1),
  status: z.enum(["pending", "active", "disabled"]), version: count,
  portal_slug: z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/),
  currency: z.string().regex(/^[A-Z]{3}$/), shipping_cents: count,
  tax_basis_points: z.number().int().min(0).max(10000),
});
export const IncomingPurchaseLine = z.strictObject({
  id, link_id: id, supplier_id: id, supplier_name: z.string().min(1), order_id: id,
  order_number: z.string().min(1), order_status: z.string(), payment_status: z.string(), backordered:z.boolean().default(false),
  product_name: z.string().min(1), sku: z.string().min(1), source_variant_id: id,
  source_batch_id: id.nullable(), units_per_pack: pack.nullable(),
  package_count: count, received_packages: count, receiving_version: count,
  supplier_lot_number: z.string().nullable(), manufactured_at: z.string().nullable(), expires_at: z.string().nullable(),
  shipped: z.boolean(), tracking_number: z.string().nullable(),
  mappings: z.array(z.strictObject({ id, destination_variant_id: id, sku: z.string(), product_name: z.string(), units_per_pack: pack })).max(100),
}).refine(line => line.package_count > 0 && line.received_packages <= line.package_count && line.mappings.every(m => m.units_per_pack === line.units_per_pack));
export const PurchasingWorkspace = z.strictObject({
  client_id: id, suppliers: z.array(SupplierConnection).max(100), incoming: z.array(IncomingPurchaseLine).max(200),
  has_more: z.boolean(),
});
export const PurchaseReceipt = z.strictObject({
  client_id: id, source_line_id: id, receipt_id: id, batch_id: id,
  package_count: count.refine(n => n > 0), total_received: count.refine(n => n > 0),
  version: count.refine(n => n > 0), status: z.literal("received_into_quarantine"),
  source_stock_changed: z.literal(false),
}).refine(receipt=>receipt.package_count<=receipt.total_received);
export type IncomingLine = z.infer<typeof IncomingPurchaseLine>;
export const SupplierSetup = z.strictObject({supplier_id:id,accounts:z.array(z.strictObject({id,name:z.string().min(1)})).max(100)});

/** A scan loads a shipment for review. It never dispatches a receiving write. */
export function parsePurchaseScan(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const result = /^SOLSEAL:INCOMING:([0-9a-f-]{36})$/i.exec(value.trim());
  return result && id.safeParse(result[1]).success ? result[1].toLowerCase() : null;
}
export function purchaseScanCode(orderId: string) {
  return `SOLSEAL:INCOMING:${id.parse(orderId)}`;
}
export function incomingPurchaseState(line: IncomingLine) {
  if (line.received_packages === line.package_count) return "Received · see inventory for quality status";
  if (["cancelled", "canceled"].includes(line.order_status)) return "Cancelled";
  if (line.received_packages > 0) return "Part received";
  if (line.backordered) return line.payment_status==='paid'?"Backordered · paid · awaiting stock":line.payment_status==='pending'?"Backordered · awaiting payment":"Backorder · payment review";
  if (line.payment_status !== "paid") return "Awaiting payment";
  return line.shipped ? "In transit" : "Awaiting dispatch";
}
export function receivingDelta(line: IncomingLine, total: unknown): number | null {
  const parsed = count.safeParse(total);
  if (!parsed.success || line.backordered || !line.shipped || line.payment_status !== "paid" ||
      ["cancelled", "canceled"].includes(line.order_status) || !line.source_batch_id || !line.supplier_lot_number ||
      !line.units_per_pack || parsed.data <= line.received_packages || parsed.data > line.package_count) return null;
  return parsed.data - line.received_packages;
}
