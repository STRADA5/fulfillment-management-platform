import { z } from "zod";

export const PackingSheetSchema = z.object({
  workspace: z.object({ id: z.uuid(), name: z.string() }),
  order_id: z.uuid(), order_number: z.string(), created_at: z.string(), status: z.string(),
  submitted_by_code: z.string().nullable(),
  shipping_address: z.record(z.string(), z.unknown()).nullable(),
  items: z.array(z.object({
    id: z.uuid(), name: z.string(), sku: z.string().nullable(), quantity: z.number().int().positive(),
    lots: z.array(z.object({ lot_number: z.string(), quantity: z.number().int().positive(), status: z.string(), expires_at: z.string().nullable(), needs_review: z.boolean() })),
  })),
  shipments: z.array(z.object({ id: z.uuid(), carrier: z.string().nullable(), tracking_number: z.string().nullable(), status: z.string(), shipped_at: z.string().nullable() })),
});

export type PackingSheet = z.infer<typeof PackingSheetSchema>;

/** Only delivery fields belong on the worksheet; never render arbitrary JSON metadata. */
export function packingAddress(address: PackingSheet["shipping_address"]) {
  if (!address) return [];
  const field = (...keys: string[]) => keys.map(key => address[key]).find(value => typeof value === "string" && value.trim()) as string | undefined;
  return [field("name", "full_name"), field("company"), field("line1", "address_line_1"), field("line2", "address_line_2"),
    [field("city"), field("region", "state"), field("postal_code", "postalCode")].filter(Boolean).join(", "), field("country", "country_code")].filter((value): value is string => Boolean(value));
}
