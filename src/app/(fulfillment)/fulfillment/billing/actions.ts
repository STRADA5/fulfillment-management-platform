"use server";
import { getFulfillmentSession } from "@/lib/fulfillment-operations/data";
export async function openFulfillmentAccessBilling(_form:FormData) { await getFulfillmentSession(); throw new Error("Billing integration is not configured for this independent installation."); }
