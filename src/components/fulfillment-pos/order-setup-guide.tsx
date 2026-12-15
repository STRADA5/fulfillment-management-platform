import { WorkspaceText } from "@/components/localization/workspace-language";
import Link from "next/link";
import type { PosSellerWorkspace } from "@/lib/fulfillment-pos/contracts";
import { operableRegisters, pricedCatalog } from "@/lib/fulfillment-pos/order-readiness";
export function OrderSetupGuide({ tenantId, workspaceName, workspace, canManage, canManageInventory }: {
    tenantId: string;
    workspaceName: string;
    workspace: PosSellerWorkspace;
    canManage: boolean;
    canManageInventory: boolean;
}) {
    const registers = operableRegisters(workspace);
    const catalog = pricedCatalog(workspace);
    const buyerReady = !workspace.requires_organization_pricing || workspace.organizations.some((buyer) => buyer.pricing_tier);
    const stockReady = catalog.some((item) => item.batches.some((batch) => registers.some((register) => register.location_id === batch.location_id)));
    return <section className="rounded-xl border border-slate-200 bg-white p-5" aria-label="Order setup checklist">
    <h3 className="font-semibold"><WorkspaceText text="Order setup for "/>{workspaceName}</h3>
    <ul className="mt-4 space-y-4 text-sm">
      <li><p className="font-semibold">{workspace.order_setup.active_location_count ? <WorkspaceText text="✓ Selling location available"/> : <WorkspaceText text="Selling location needed"/>}</p><p className="mt-1 text-slate-600">{canManageInventory ? <Link className="text-blue-700" href={`/fulfillment/inventory?client=${tenantId}`}><WorkspaceText text="Open warehouse setup to manage locations and stock →"/></Link> : <WorkspaceText text="Ask this workspace’s manager to create an active selling location."/>}</p></li>
      <li><p className="font-semibold">{registers.length ? <WorkspaceText text="✓ Register available to you"/> : <WorkspaceText text="Usable register needed"/>}</p><p className="mt-1 text-slate-600">{canManage ? <WorkspaceText text="Use the register controls below. Sellers need an active assignment; platform admins can use active registers without a duplicate staff assignment."/> : <WorkspaceText text="Ask this workspace’s manager to assign you to an active register."/>}</p></li>
      {workspace.requires_organization_pricing ? <li><p className="font-semibold">{buyerReady ? <WorkspaceText text="✓ Buyer pricing available"/> : <WorkspaceText text="Buyer pricing needed"/>}</p><p className="mt-1 text-slate-600"><WorkspaceText text="Each buyer business has its own price tier. Ask "/>{workspaceName}<WorkspaceText text="'s manager to review it under Customer portal."/></p></li> : null}
      <li><p className="font-semibold">{catalog.length && stockReady ? <WorkspaceText text="✓ Priced catalog stock available"/> : !catalog.length ? <WorkspaceText text="Priced products needed"/> : <WorkspaceText text="Register stock needed"/>}</p><p className="mt-1 text-slate-600">{!catalog.length ? <WorkspaceText text="Ask {0}’s manager to finish product and price setup in SolSeal." values={{ "0": String(workspaceName) }}/> : <WorkspaceText text="Stock must be available at a register you can use. Inventory totals can include other locations."/>}</p></li>
    </ul>
    <p className="mt-4 border-t border-slate-200 pt-4 text-xs text-slate-500"><WorkspaceText text="This checklist covers order entry. Tax coverage and a valid payment method are still required at checkout."/></p>
  </section>;
}
