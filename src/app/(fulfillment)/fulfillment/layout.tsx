import { FulfillmentIdentityProvider } from "@/components/fulfillment-operations/identity";
import type { ReactNode } from "react";
import { getFulfillmentSession } from "@/lib/fulfillment-operations/data";
import { FulfillmentGlobalSearch } from "@/components/fulfillment-operations/global-search";
import "./operations.css";

export const dynamic = "force-dynamic";
export default async function FulfillmentLayout({ children }: {children:ReactNode}) {
  const { userCode } = await getFulfillmentSession();
  return <FulfillmentIdentityProvider code={userCode}><FulfillmentGlobalSearch />{children}</FulfillmentIdentityProvider>;
}
