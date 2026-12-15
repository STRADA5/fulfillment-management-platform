import { z } from "zod";
import {ApprovedPosPrices,SellingPriceMode} from './approved-prices';
import {BuyerAccountPricePlan} from '@/lib/customer-portal/buyer-price-plans';

const uuid = z.uuid();
const PosCustomerSchema = z.object({
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.record(z.string(), z.string().nullable()),
  organization: z.object({
    id: uuid,
    name: z.string(),
    pricing_tier: BuyerAccountPricePlan,
    commercial_version: z.number().int().positive(),
  }).nullable().optional(),
});

const PosWorkspaceSchema = z.object({
  registers: z.array(z.object({ id: uuid, location_id: uuid, location_name: z.string(), code: z.string(), name: z.string(), status: z.enum(["active", "disabled"]), accepts_cash: z.boolean(), version: z.number().int().positive() })),
  open_sessions: z.array(z.object({ id: uuid, register_id: uuid, actor_user_id: uuid, opening_cash_cents: z.number().int().nonnegative(), opened_at: z.string(), version: z.number().int().positive() })),
  quotes: z.array(z.object({ id: uuid, register_id: uuid, location_id: uuid, fulfillment_method: z.enum(["local_handover", "shipment"]), subtotal_cents: z.number().int().nonnegative(), discount_cents: z.number().int().nonnegative(), tax_cents: z.number().int().nonnegative(), total_cents: z.number().int().nonnegative(), status: z.literal("open"), expires_at: z.string(), version: z.number().int().positive(), created_at: z.string() })),
  sales: z.array(z.object({ id: uuid, order_id: uuid, order_number: z.string(), register_id: uuid, actor_user_id: uuid, payment_method: z.enum(["cash", "online"]), status: z.enum(["awaiting_payment", "paid", "cancelled", "refunded", "review_required"]), net_sales_cents: z.number().int().nonnegative(), created_at: z.string() })),
});

export const PosSellerWorkspaceSchema = PosWorkspaceSchema.extend({
  approved_prices: ApprovedPosPrices.optional(),
  shipping_tax_policies:z.array(z.object({region:z.string().regex(/^[A-Z]{2}$/),tax_treatment:z.enum(['taxable','exempt']),reference:z.string(),version:z.number().int().positive()})).default([]),
  order_setup: z.object({ operable_register_ids: z.array(uuid), active_location_count: z.number().int().nonnegative() }),
  requires_organization_pricing: z.boolean(),
  organizations: z.array(z.object({
    id: uuid,
    name: z.string(),
    pricing_tier: BuyerAccountPricePlan.nullable(),
    commercial_version: z.number().int().positive(),
  })),
  catalog: z.array(z.object({
    product_id: uuid,
    product_name: z.string(),
    slug: z.string(),
    short_description: z.string().nullable(),
    category_name: z.string().nullable(),
    variant_id: uuid,
    variant_name: z.string(),
    sku: z.string().nullable(),
    price_cents: z.number().int().nonnegative(),
    currency: z.literal("USD"),
    tier_2_individual_cents: z.number().int().positive().nullable(),
    tier_2_kit_cents: z.number().int().positive().nullable(),
    tier_3_individual_cents: z.number().int().positive().nullable(),
    tier_3_kit_cents: z.number().int().positive().nullable(),
    kit_quantity: z.number().int().positive().nullable(),
    image_url: z.string().nullable(),
    available_quantity: z.number().int().nonnegative(),
    batches: z.array(z.object({
      location_id: uuid,
      batch_id: uuid,
      lot_number: z.string(),
      quantity_on_hand: z.number().int().positive(),
    })),
  })),
  quotes: z.array(z.object({
    id: uuid,
    register_id: uuid,
    location_id: uuid,
    fulfillment_method: z.enum(["local_handover", "shipment"]),
    subtotal_cents: z.number().int().nonnegative(),
    discount_cents: z.number().int().nonnegative(),
    tax_cents: z.number().int().nonnegative(),
    total_cents: z.number().int().nonnegative(),
    status: z.literal("open"),
    expires_at: z.string(),
    version: z.number().int().positive(),
    created_at: z.string(),
    customer_snapshot: PosCustomerSchema.or(z.object({}).passthrough()),
    organization_account_id: uuid.nullable(),
    organization_pricing_tier: BuyerAccountPricePlan.nullable(),
    selling_price_mode:SellingPriceMode.nullable().optional(),
    shipping_cents:z.number().int().nonnegative().default(0),
    lines: z.array(z.object({
      product_name: z.string(),
      sku: z.string().nullable(),
      quantity: z.number().int().positive(),
      unit_price_cents: z.number().int().nonnegative(),
      line_total_cents: z.number().int().nonnegative(),
    })),
  })),
});

export type PosSellerWorkspace = z.infer<typeof PosSellerWorkspaceSchema>;
