import { z } from "zod";

const receipt = z.object({
  transferId: z.uuid(),
  expectedVersion: z.coerce.number().int().positive(),
  lines: z.array(z.object({
    line_id: z.uuid(),
    quantity_received: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().nonnegative().max(2147483647)),
  })).min(1).max(200),
}).refine(value => new Set(value.lines.map(line => line.line_id)).size === value.lines.length, "Duplicate receipt lines");

export function parseTransferReceipt(form: FormData) {
  const ids = form.getAll("lineId");
  const quantities = form.getAll("quantityReceived");
  return receipt.safeParse({
    transferId: form.get("transferId"),
    expectedVersion: form.get("expectedVersion"),
    lines: ids.length === quantities.length ? ids.map((id, index) => ({ line_id: id, quantity_received: quantities[index] })) : [],
  });
}
