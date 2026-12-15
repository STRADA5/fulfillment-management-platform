import {AcceptedQuotes} from '@/components/fulfillment-quotes/accepted-quotes';
import { notFound } from "next/navigation";
import { canSwitchFulfillmentWorkspaces, canUseFulfillmentPos, isClientWorkspaceView } from "@/lib/fulfillment-access/client-capabilities";
import { listFulfillmentAccessContexts } from "@/lib/fulfillment-access/data";
import { getFulfillmentSession, listFulfillmentWorkspaces, readFulfillmentOperations } from "@/lib/fulfillment-operations/data";
import { OperationsShell } from "@/components/fulfillment-operations/shell";
import { OperationsView } from "@/components/fulfillment-operations/views";
import { WorkspaceSettings } from "@/components/fulfillment-operations/workspace-settings";
import { readPosSellerWorkspace } from "@/lib/fulfillment-pos/data";
import { operationPage } from "@/lib/fulfillment-operations/filters";
import { orderReadiness } from "@/lib/fulfillment-pos/order-readiness";
import {InventoryTabs} from '@/components/fulfillment-operations/inventory-tabs';
import {SharedStockInventory} from '@/components/fulfillment-operations/shared-stock-view';
import {readSharedStockView} from '@/lib/fulfillment-inventory/shared-stock-view-data';
import {SharedOrdersList} from '@/components/fulfillment-pos/shared-orders-list';
import {SharedStockSummary} from '@/components/fulfillment-operations/shared-stock-summary';

export default async function OperationsPage({params,searchParams}:{params:Promise<{tenantId:string;section?:string[]}>;searchParams:Promise<{updated?:string;error?:string;filter?:string;page?:string;category?:string;q?:string;stockPage?:string}>}) {
  const {tenantId,section=[]} = await params;
  const view=section[0] ?? "dashboard";
  if (section.length > 1 || !["dashboard","orders","inventory","shipments","settings"].includes(view)) notFound();
  if (view === "settings") return <WorkspaceSettings tenantId={tenantId} query={await searchParams} />;
  const query = await searchParams;
  const [snapshot,contexts,{user},workspaces]=await Promise.all([
    readFulfillmentOperations(tenantId,view,query.filter,view === "dashboard" ? 1 : operationPage(query.page),query.category),listFulfillmentAccessContexts(),getFulfillmentSession(),listFulfillmentWorkspaces(),
  ]);
  // Keep the route itself behind the same workspace allow-list used by the
  // switcher. This prevents an otherwise valid UUID from rendering a page for
  // a workspace the signed-in actor cannot access.
  if (!workspaces.some((workspace) => workspace.id === tenantId)) notFound();
  const posEnabledForActor = snapshot.pos_enabled && contexts.clients.some(
    (context) => context.client_tenant_id === tenantId && canUseFulfillmentPos(context),
  );
  const readiness = posEnabledForActor && ["dashboard", "orders"].includes(view)
    ? orderReadiness(await readPosSellerWorkspace(tenantId).catch(() => null)) : undefined;
  const clientView=isClientWorkspaceView(contexts,tenantId);
  const invoicesEnabled=snapshot.workspace.access==='owner'||contexts.clients.some(c=>c.client_tenant_id===tenantId&&c.capabilities.includes('client.orders.read'));
  const openingCountsEnabled=snapshot.workspace.access==='owner'||contexts.clients.some(c=>c.client_tenant_id===tenantId&&c.capabilities.includes('client.settings.manage'));
  const shared=view==='inventory'?await readSharedStockView(tenantId,query.category,query.q,query.stockPage):null;
  const operations=<OperationsView openingCountsEnabled={openingCountsEnabled} invoicesEnabled={invoicesEnabled} clientView={clientView} snapshot={{...snapshot,pos_enabled:posEnabledForActor}} view={view} readiness={readiness}/>;
  return <OperationsShell clientView={clientView} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} email={user.email ?? ""} platformAdmin={contexts.platform_admin} workspace={snapshot.workspace} workspaces={workspaces}>{view==='inventory'?<><InventoryTabs tenant={tenantId} name={snapshot.workspace.name} view="own"/><SharedStockInventory tenant={tenantId} data={shared} category={query.category} query={query.q}/><details className="min-w-0 rounded-xl border border-slate-700 p-4"><summary className="min-h-11 cursor-pointer font-semibold">Stock owned by {snapshot.workspace.name}</summary>{operations}</details></>:<>{view==='dashboard'?<SharedStockSummary tenant={tenantId}/>:null}{invoicesEnabled&&['dashboard','orders'].includes(view)?<SharedOrdersList tenant={tenantId}/>:null}{view==='dashboard'?<AcceptedQuotes tenant={tenantId}/>:null}{operations}</>}</OperationsShell>;
}

