import type { PosSellerWorkspace } from "./contracts";
import {approvedPackagePrice} from './approved-prices';

export type OrderReadiness = {
  state: "ready" | "location" | "register" | "buyer" | "catalog" | "stock" | "unavailable";
  title: string;
  description: string;
};

export function operableRegisters(workspace: PosSellerWorkspace) {
  return workspace.registers.filter((register) => register.status === "active"
    && workspace.order_setup.operable_register_ids.includes(register.id));
}

export function pricedCatalog(workspace: PosSellerWorkspace) {
  if(workspace.approved_prices)return workspace.catalog.filter(item=>(['retail','tier_2','tier_3'] as const).some(mode=>approvedPackagePrice(workspace.approved_prices,item.variant_id,mode)!==null));
  return workspace.catalog.filter((item) => !workspace.requires_organization_pricing || (
    item.tier_2_individual_cents !== null && item.tier_2_kit_cents !== null
    && item.tier_3_individual_cents !== null && item.tier_3_kit_cents !== null
    && item.kit_quantity !== null
  ));
}

export function initialRegisterId(workspace: PosSellerWorkspace) {
  const registers = operableRegisters(workspace);
  return (registers.find((register) => pricedCatalog(workspace).some((item) => item.batches.some(
    (batch) => batch.location_id === register.location_id && batch.quantity_on_hand > 0,
  ))) ?? registers[0])?.id ?? "";
}

export function orderReadiness(workspace: PosSellerWorkspace | null): OrderReadiness {
  if (!workspace) return { state: "unavailable", title: "Order setup could not be checked", description: "Open point of sale to retry. No setup status has been assumed." };
  if (!workspace.order_setup.active_location_count) return { state: "location", title: "Add a selling location", description: "Create an active client location before setting up a register." };
  if (!operableRegisters(workspace).length) return { state: "register", title: "Set up a usable register", description: "You need an active register at a selling location. Sellers also need a register assignment." };
  if (!workspace.approved_prices && workspace.requires_organization_pricing && !workspace.organizations.some((buyer) => buyer.pricing_tier)) return { state: "buyer", title: "Set up buyer pricing", description: "At least one active buyer business needs an assigned Tier 2 or Tier 3 price." };
  const catalog = pricedCatalog(workspace);
  if (!catalog.length) return { state: "catalog", title: "Prepare the selling catalog", description: "Publish products with active variants and the required prices before entering an order." };
  if (!catalog.some((item) => item.batches.some((batch) => batch.quantity_on_hand > 0
    && operableRegisters(workspace).some((register) => register.location_id === batch.location_id)))) return { state: "stock", title: "Add stock at a register location", description: "No eligible catalog stock is available at a register you can use. Workspace inventory may be stored elsewhere." };
  return { state: "ready", title: "New order", description: "Build an order from this workspace’s catalog. Prices, stock, tax, and payment eligibility are checked before checkout." };
}
