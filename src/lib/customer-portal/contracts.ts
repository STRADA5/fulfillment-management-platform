import { z } from "zod";
import {CustomerProductSpecificationSchema} from './product-specification-contracts';

const uuid = z.uuid();

export const CustomerPortalSchema = z.object({
  status: z.enum(["ready", "pending", "needs_request", "unavailable"]),
  portal: z.object({ slug: z.string(), name: z.string() }).optional(),
  accounts: z.array(z.object({ id: uuid, name: z.string(), portal_slug: z.string() })).default([]),
  account: z.object({
    id: uuid,
    name: z.string(),
    currency: z.string(),
    shipping_cents: z.number().int().nonnegative(),
    tax_basis_points: z.number().int().nonnegative(),
  }).optional(),
  catalog: z.array(z.object({
    id: uuid,
    variant_id: uuid,
    batch_id: uuid,
    product_name: z.string(),
    customer_specification:CustomerProductSpecificationSchema.optional(),
    variant_name: z.string(),
    sku: z.string().nullable(),
    unit_price_cents: z.number().int().nonnegative(),
    tax_basis_points:z.number().int().min(0).max(10000).nullable().optional(),
    minimum_quantity: z.number().int().positive(),
    quantity_increment: z.number().int().positive(),
    maximum_quantity: z.number().int().positive(),
    price_tiers: z.array(z.object({ minimum_quantity: z.number().int().positive(), unit_price_cents: z.number().int().positive() })),
    individual_cents: z.number().int().positive().nullable(),
    kit_cents: z.number().int().positive().nullable(),
    quantity_available: z.number().int().nonnegative(),
    image_url: z.string().nullable(),
  })).default([]),
  orders: z.array(z.object({
    id: uuid,
    order_number: z.string(),
    status: z.string(),
    payment_status: z.string(),
    subtotal_cents: z.number().int().nonnegative(),
    shipping_cents: z.number().int().nonnegative(),
    tax_cents: z.number().int().nonnegative(),
    total_cents: z.number().int().nonnegative(),
    created_at: z.string(),
    backordered:z.boolean().optional(),backorder_request_id:uuid.nullable().optional(),
  })).default([]),
});

export type CustomerPortal = z.infer<typeof CustomerPortalSchema>;
