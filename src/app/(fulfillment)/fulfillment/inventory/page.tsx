import { StockTransferForm } from "@/components/fulfillment-operations/stock-transfer-form";
import { StockQuantityTable } from "@/components/fulfillment-operations/stock-quantity-table";
import { ClientInventoryTasks } from "@/components/fulfillment-operations/client-inventory-tasks";
import { OperationsShell } from "@/components/fulfillment-operations/shell";
import { getFulfillmentSession, listFulfillmentWorkspaces } from "@/lib/fulfillment-operations/data";
import Link from "next/link";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { canManageFulfillmentInventory, canSwitchFulfillmentWorkspaces, isClientWorkspaceView } from "@/lib/fulfillment-access/client-capabilities";
import { listFulfillmentAccessContexts, readFulfillmentAccessManagement } from "@/lib/fulfillment-access/data";
import { WarehouseAssignments } from "./warehouse-assignments";
import { readFulfillmentInventoryConfiguration, readFulfillmentLinkedOrders, readFulfillmentStockWorkspace } from "@/lib/fulfillment-inventory/data";
import { toDisplayLabel } from "@/lib/utils";
import {SharedStockInventory} from '@/components/fulfillment-operations/shared-stock-view';
import {readSharedStockView} from '@/lib/fulfillment-inventory/shared-stock-view-data';
import {
  cancelFulfillmentLinkAction, createFulfillmentLocationAction, decideFulfillmentSkuMappingAction,
  dispatchFulfillmentTransferAction, initializeFulfillmentStockAction, linkFulfillmentOrderAction,
  proposeFulfillmentSkuMappingAction, receiveFulfillmentReturnAction, receiveFulfillmentTransferAction,
  registerFulfillmentOrderSplitAction, requestFulfillmentTransferAction,
} from "./actions";

const messages: Record<string, string> = {
  "assignment-saved": "Location assignment saved.",
  "location-created": "Location created.", "mapping-proposed": "SKU mapping proposed for client confirmation.",
  "mapping-updated": "SKU mapping updated.", "stock-initialized": "Batch stock projection initialized.",
  "transfer-requested": "Transfer requested.", "transfer-dispatched": "Transfer dispatched.", "transfer-received": "Transfer receipt recorded.",
  "split-registered": "The independently payable order split was registered.", "order-linked": "Order workflow linked.",
  "link-cancelled": "Retail cancellation recorded; procurement was not cancelled.", "return-received": "Return received into quarantine without changing payment state.",
};

const commonLocationTimeZones = [
  ["America/New_York", "Eastern (New York)"],
  ["America/Chicago", "Central (Chicago)"],
  ["America/Denver", "Mountain (Denver)"],
  ["America/Phoenix", "Arizona (Phoenix)"],
  ["America/Los_Angeles", "Pacific (Los Angeles)"],
  ["America/Anchorage", "Alaska (Anchorage)"],
  ["Pacific/Honolulu", "Hawaii (Honolulu)"],
] as const;

const otherLocationTimeZones = [...Intl.supportedValuesOf("timeZone"), "UTC"]
  .filter((zone) => !commonLocationTimeZones.some(([value]) => value === zone))
  .sort();

const inventoryErrors: Partial<Record<string, string>> = {
  "assignment-unverified": "The assignment could not be confirmed. Check the current assignment before retrying.",
  changed: "The record changed. Refresh and retry.",
  invalid: "Check the submitted identifiers and values.",
  "location-invalid": "Check the location name, code, address, and time zone. Use letters, numbers, dots, underscores, or hyphens for the location code.",
  "location-code-exists": "A location already uses that code in this workspace. Choose a different code.",
  "location-access": "Your current access does not allow creating locations in this workspace.",
};

function Field({ name, label, required = true, type = "text" }: { name: string; label: string; required?: boolean; type?: string }) {
  return <label className="grid gap-1 text-xs font-medium text-slate-700">{label}<input name={name} required={required} type={type} className="min-h-10 rounded-md border border-slate-300 px-3 font-mono text-xs" /></label>;
}

function Method({ name }: { name: string }) {
  return <select name={name} className="min-h-10 rounded-md border border-slate-300 px-3 text-sm"><option value="shipment">Shipment</option><option value="local_handover">Local handover</option></select>;
}

function Submit({ children }: { children: React.ReactNode }) {
  return <button className="min-h-10 rounded-md bg-slate-950 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800" type="submit">{children}</button>;
}

export default async function FulfillmentInventoryPage({ searchParams }: { searchParams: Promise<{ provider?: string; client?: string; updated?: string; error?: string }> }) {
  const query = await searchParams;
  const [shellSession, workspaces] = await Promise.all([getFulfillmentSession(), listFulfillmentWorkspaces()]);
  const workspace = workspaces.find((item) => item.id === query.client) ?? null;
  const contexts = await listFulfillmentAccessContexts();
  const providerId = z.uuid().safeParse(query.provider).success ? query.provider : undefined;
  const clientTenantId = z.uuid().safeParse(query.client).success ? query.client : undefined;
  // The provider configuration RPC is manager-only, even for assigned warehouse staff.
  const manageableProviders = contexts.providers.filter((provider) => contexts.platform_admin ||
    (provider.status === "active" && provider.role === "provider_manager"));
  const authorizedProvider = manageableProviders.find((item) => item.id === providerId);
  const staffProviders = contexts.providers.filter((provider) => provider.role === "warehouse_staff");
  const manageableClients = contexts.clients.filter(canManageFulfillmentInventory);
  const authorizedClient = manageableClients.find((item) => item.client_tenant_id === clientTenantId);
  const showWarehouseStaffNotice = !authorizedProvider && !authorizedClient && (providerId
    ? staffProviders.some((provider) => provider.id === providerId)
    : staffProviders.length > 0 && manageableProviders.length === 0 && manageableClients.length === 0);
  const scope = authorizedProvider ? { providerId: authorizedProvider.id } : authorizedClient ? { clientTenantId: authorizedClient.client_tenant_id } : null;
  const [configuration, stock, linkedOrders, team] = scope ? await Promise.all([
    readFulfillmentInventoryConfiguration(scope), readFulfillmentStockWorkspace(scope),
    scope.clientTenantId ? readFulfillmentLinkedOrders(scope.clientTenantId) : Promise.resolve([]),
    readFulfillmentAccessManagement(scope).catch(() => null),
  ]) : [null, null, [], null];
  const returnTo = authorizedProvider ? `/fulfillment/inventory?provider=${authorizedProvider.id}` : authorizedClient ? `/fulfillment/inventory?client=${authorizedClient.client_tenant_id}` : "/fulfillment/inventory";
  const scopeKind = authorizedProvider ? "provider" : "client";
  const scopeId = authorizedProvider?.id ?? authorizedClient?.client_tenant_id;
  const sharedStock = authorizedClient ? await readSharedStockView(authorizedClient.client_tenant_id,'all','',1) : null;

  return <OperationsShell providerWorkspace={authorizedProvider} clientView={isClientWorkspaceView(contexts,workspace?.id)} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} email={shellSession.user.email ?? ""} platformAdmin={contexts.platform_admin} workspace={workspace} workspaces={workspaces}><div className="mx-auto max-w-7xl">
    <Link href={workspace ? `/fulfillment/${workspace.id}/settings` : "/fulfillment"} className="text-sm font-medium text-slate-600 hover:text-slate-950">← Fulfillment</Link>
    <h1 className="mt-3 text-3xl font-semibold tracking-tight">{authorizedClient?"Inventory":"Warehouse tools"}</h1>
    <p className="mt-2 text-sm text-slate-600">{authorizedClient?`Shop, track incoming purchases, and view your company's stock.`:"Manage locations, stock movements and warehouse operations."}</p>
    {query.updated && messages[query.updated] ? <p role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{messages[query.updated]}</p> : null}
    {query.error ? <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">{Object.hasOwn(inventoryErrors, query.error) ? inventoryErrors[query.error] : "The operation was rejected. Verify authority, relationship, stock, and current state."}</p> : null}

    {manageableProviders.length+manageableClients.length>1?<section className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {manageableProviders.map((provider) => <Link key={provider.id} href={`/fulfillment/inventory?provider=${provider.id}`} className={`rounded-xl border bg-white p-5 ${provider.id === authorizedProvider?.id ? "border-slate-950" : "border-slate-200"}`}><p className="font-semibold">{provider.name}</p><p className="mt-1 text-xs text-slate-600">Provider custody workspace</p></Link>)}
      {[...new Map(manageableClients.map((client) => [client.client_tenant_id, client])).values()].map((client) => <Link key={client.client_tenant_id} href={`/fulfillment/inventory?client=${client.client_tenant_id}`} className={`rounded-xl border bg-white p-5 ${client.client_tenant_id === authorizedClient?.client_tenant_id ? "border-slate-950" : "border-slate-200"}`}><p className="font-semibold">{client.name}</p><p className="mt-1 text-xs text-slate-600">Client stock and order workspace</p></Link>)}
    </section>:null}

    {!scope || !configuration || !stock || !scopeId ? <p className="mt-8 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">{showWarehouseStaffNotice ? "Warehouse staff access is active. Inventory setup is for workspace managers. Contact your manager about your warehouse assignment and inspection work." : "Choose an authorized provider or client workspace."}</p> : <>
      {authorizedClient?<ClientInventoryTasks client={authorizedClient.client_tenant_id}/>:null}
      {authorizedClient?<SharedStockInventory tenant={authorizedClient.client_tenant_id} data={sharedStock} category="all" query=""/>:null}
      {authorizedClient?<details className="mt-5 rounded-xl border border-slate-700 p-4"><summary className="min-h-11 cursor-pointer font-semibold">Stock owned by {authorizedClient.name}</summary><StockQuantityTable balances={stock.balances}/></details>:<StockQuantityTable balances={stock.balances}/>}
      <details open={!authorizedClient} className="mt-8 rounded-xl border border-slate-700 p-4">
      <summary className="cursor-pointer font-semibold">{authorizedClient?"Warehouse settings and advanced tools":"Warehouse operations"}</summary>
      {authorizedClient?<p className="mt-3 text-sm text-slate-400">Location setup and specialist warehouse controls. Your daily inventory tasks are above.</p>:null}
      <WarehouseAssignments configuration={configuration} team={team?.scope_id === scopeId && team.scope_kind === scopeKind ? team : null} returnTo={returnTo} />
      <div className="mt-8 grid gap-6 xl:grid-cols-2">
        <Card><CardHeader><h2 className="text-lg font-semibold">Locations</h2></CardHeader><CardContent className="grid gap-4">
          {configuration.locations.map((location) => <div key={location.id} className="rounded-lg border p-4"><div className="flex justify-between gap-3"><div><p className="font-medium">{location.name} <span className="font-mono text-xs text-slate-500">{location.code}</span></p><p className="text-xs text-slate-600">{toDisplayLabel(location.kind)} · {location.city}, {location.region} · {location.timezone}</p></div><Badge variant={location.status === "active" ? "success" : "outline"}>{toDisplayLabel(location.status)}</Badge></div><p className="mt-2 break-all font-mono text-[11px] text-slate-500">{location.id}</p></div>)}
          {!configuration.locations.length ? <p className="text-sm text-slate-600">No locations yet.</p> : null}
          <form action={createFulfillmentLocationAction} className="grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-2">
            <input type="hidden" name="returnTo" value={returnTo}/><input type="hidden" name="scopeKind" value={scopeKind}/><input type="hidden" name="scopeId" value={scopeId}/>
            <Field name="name" label="Location name"/><Field name="code" label="Code"/><label className="grid gap-1 text-xs font-medium">Kind<select name="kind" className="min-h-10 rounded-md border px-3"><option value={scopeKind === "provider" ? "warehouse" : "store"}>{scopeKind === "provider" ? "Warehouse" : "Store"}</option>{scopeKind === "client" ? <option value="rep">Rep location</option> : null}</select></label>
            <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-700">
              Time zone
              <select name="timezone" required defaultValue="" className="min-h-10 w-full rounded-md border border-slate-300 px-3 text-sm">
                <option value="" disabled>Choose a time zone</option>
                <optgroup label="Common US time zones">
                  {commonLocationTimeZones.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </optgroup>
                <optgroup label="Other time zones">
                  {otherLocationTimeZones.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
                </optgroup>
              </select>
            </label>
            <Field name="line1" label="Address line"/><Field name="city" label="City"/><Field name="region" label="Region"/><Field name="postalCode" label="Postal code"/>
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Country
              <select name="countryCode" defaultValue="US" className="min-h-10 rounded-md border border-slate-300 px-3 text-sm">
                <option value="US">United States</option>
              </select>
            </label>
            <Submit>Create location</Submit>
          </form>
        </CardContent></Card>

        <Card><CardHeader><h2 className="text-lg font-semibold">SKU mappings</h2></CardHeader><CardContent className="grid gap-4">
          {configuration.mappings.map((mapping) => <div key={mapping.id} className="rounded-lg border p-4"><p className="font-medium">{mapping.provider_sku} → {mapping.client_sku}</p><p className="mt-1 font-mono text-[11px] text-slate-500">{mapping.id}</p><div className="mt-3 flex items-center justify-between gap-3"><Badge variant={mapping.status === "active" ? "success" : "outline"}>{toDisplayLabel(mapping.status)}</Badge>{scopeKind === "client" ? <form action={decideFulfillmentSkuMappingAction} className="flex gap-2"><input type="hidden" name="returnTo" value={returnTo}/><input type="hidden" name="mappingId" value={mapping.id}/><input type="hidden" name="expectedVersion" value={mapping.version}/><select name="status" className="min-h-10 rounded-md border px-2 text-sm"><option value="active">Activate</option><option value="rejected">Reject</option><option value="disabled">Disable</option></select><Submit>Apply</Submit></form> : null}</div></div>)}
          {scopeKind === "provider" ? <form action={proposeFulfillmentSkuMappingAction} className="grid gap-3 rounded-lg bg-slate-50 p-4"><input type="hidden" name="returnTo" value={returnTo}/><Field name="relationshipId" label="Relationship UUID"/><Field name="providerVariantId" label="Provider variant UUID"/><Field name="clientVariantId" label="Client variant UUID"/><Submit>Propose mapping</Submit></form> : null}
        </CardContent></Card>
      </div>

      <Card className="mt-6"><CardHeader><h2 className="text-lg font-semibold">Stock and transfers</h2><p className="text-sm text-slate-600">On-hand projection is shown beside batch-plus-reservation authority.</p></CardHeader><CardContent>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{stock.balances.map((balance) => <div key={balance.id} className="rounded-lg border p-4"><p className="font-medium">{balance.location_name}</p><p className="mt-1 text-sm">On hand {balance.quantity_on_hand} · authoritative {balance.authoritative_on_hand}</p><p className="mt-2 break-all font-mono text-[11px] text-slate-500">Batch {balance.batch_id} · lot {balance.lot_number}</p></div>)}</div>
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <form action={initializeFulfillmentStockAction} className="grid gap-3 rounded-lg bg-slate-50 p-4"><h3 className="font-semibold">Initialize a batch projection</h3><input type="hidden" name="returnTo" value={returnTo}/><Field name="ownerTenantId" label="Stock-owner tenant UUID"/><Field name="custodianProviderId" label="Custodian provider UUID (optional)" required={false}/><Field name="locationId" label="Location UUID"/><Field name="batchId" label="Batch UUID"/><Submit>Initialize stock</Submit></form>
          <StockTransferForm locations={configuration.locations} balances={stock.balances} returnTo={returnTo} />
          <details className="rounded-lg border p-4"><summary className="cursor-pointer font-medium">Advanced title and custody transfer</summary>
          <form action={requestFulfillmentTransferAction} className="grid gap-3 rounded-lg bg-slate-50 p-4"><h3 className="font-semibold">Request custody/title transfer</h3><input type="hidden" name="returnTo" value={returnTo}/><Field name="sourceLocationId" label="Source location UUID"/><Field name="destinationLocationId" label="Destination location UUID"/><Field name="batchId" label="Source batch UUID"/><Field name="destinationBatchId" label="Quarantine destination batch UUID (title only)" required={false}/><Field name="quantity" label="Integer quantity" type="number"/><label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" name="titleTransfer"/> Transfer title</label><Submit>Request transfer</Submit></form>
          </details>
        </div>
        <div className="mt-5 grid gap-3">{stock.transfers.map((transfer) => <div key={transfer.id} className="rounded-lg border p-4"><div className="flex flex-wrap justify-between gap-3"><div><p className="font-medium">{transfer.source_name} → {transfer.destination_name}</p><p className="text-xs text-slate-600">{transfer.title_transfer ? "Title and custody" : "Custody only"} · version {transfer.version}</p></div><Badge variant={transfer.status === "received" ? "success" : transfer.status === "exception" ? "danger" : "outline"}>{toDisplayLabel(transfer.status)}</Badge></div><p className="mt-2 font-mono text-[11px] text-slate-500">{transfer.id}</p>{transfer.status === "requested" ? <form action={dispatchFulfillmentTransferAction} className="mt-3"><input type="hidden" name="returnTo" value={returnTo}/><input type="hidden" name="transferId" value={transfer.id}/><input type="hidden" name="expectedVersion" value={transfer.version}/><Submit>Dispatch</Submit></form> : null}{transfer.status === "dispatched" && transfer.lines.length ? <form action={receiveFulfillmentTransferAction} className="mt-3 grid gap-3"><input type="hidden" name="returnTo" value={returnTo}/><input type="hidden" name="transferId" value={transfer.id}/><input type="hidden" name="expectedVersion" value={transfer.version}/><p className="text-sm text-slate-600">Count each lot received. A shortage records a discrepancy for review.</p>{transfer.lines.map((line, index) => <label key={line.id} className="grid gap-1 text-sm">{stock.balances.find(balance => balance.batch_id === line.batch_id)?.lot_number ?? `Lot ${index + 1}`} · {line.quantity_sent} sent<input type="hidden" name="lineId" value={line.id}/><input name="quantityReceived" type="number" required min="0" max={line.quantity_sent} step="1" className="min-h-11 w-28 rounded-md border px-3" /></label>)}<Submit>Record receipt</Submit></form> : null}</div>)}</div>
      </CardContent></Card>

      {authorizedClient ? <Card className="mt-6"><CardHeader><h2 className="text-lg font-semibold">Linked orders, obligations, and returns</h2><p className="text-sm text-slate-600">Retail revenue, procurement, and the currently unpriced fulfillment fee stay independent.</p></CardHeader><CardContent className="grid gap-5">
        {linkedOrders.map((order) => <div key={order.id} className="rounded-lg border p-4"><div className="flex flex-wrap justify-between gap-3"><div><p className="font-medium">{order.order_number} · {toDisplayLabel(order.workflow)}</p><p className="text-xs text-slate-600">{order.source_name} · {toDisplayLabel(order.fulfillment_method)}</p></div><Badge variant={order.status === "active" ? "success" : order.status === "review_required" ? "warning" : "outline"}>{toDisplayLabel(order.hold_code ?? order.status)}</Badge></div><div className="mt-3 grid gap-2 sm:grid-cols-3">{order.obligations.map((obligation) => <div key={obligation.kind} className="rounded bg-slate-50 p-3 text-xs"><p className="font-semibold">{toDisplayLabel(obligation.kind)}</p><p>{obligation.amount_cents === null ? "Unpriced" : `$${(obligation.amount_cents / 100).toFixed(2)}`} · {toDisplayLabel(obligation.status)}</p></div>)}</div><p className="mt-2 font-mono text-[11px] text-slate-500">{order.id}</p><form action={cancelFulfillmentLinkAction} className="mt-3"><input type="hidden" name="returnTo" value={returnTo}/><input type="hidden" name="linkedOrderId" value={order.id}/><input type="hidden" name="expectedVersion" value={order.version}/><Submit>Record existing retail cancellation</Submit></form></div>)}
        <div className="grid gap-4 xl:grid-cols-3">
          <form action={registerFulfillmentOrderSplitAction} className="grid gap-3 rounded-lg bg-slate-50 p-4"><h3 className="font-semibold">Register two payable orders</h3><input type="hidden" name="returnTo" value={returnTo}/><input type="hidden" name="clientTenantId" value={authorizedClient.client_tenant_id}/><Field name="orderOne" label="Order one UUID"/><Field name="locationOne" label="Source one UUID"/><Method name="methodOne"/><Field name="orderTwo" label="Order two UUID"/><Field name="locationTwo" label="Source two UUID"/><Method name="methodTwo"/><Submit>Register split</Submit></form>
          <form action={linkFulfillmentOrderAction} className="grid gap-3 rounded-lg bg-slate-50 p-4"><h3 className="font-semibold">Link order workflow</h3><input type="hidden" name="returnTo" value={returnTo}/><input type="hidden" name="clientTenantId" value={authorizedClient.client_tenant_id}/><Field name="retailOrderId" label="Retail order UUID"/><label className="grid gap-1 text-xs font-medium">Workflow<select name="workflow" className="min-h-10 rounded-md border px-3"><option value="local">Local</option><option value="client_warehouse">Client-owned warehouse</option><option value="supplier_owned">Supplier-owned</option></select></label><Field name="providerId" label="Provider UUID (if applicable)" required={false}/><Field name="relationshipId" label="Relationship UUID (if applicable)" required={false}/><Field name="wholesaleOrderId" label="Wholesale order UUID (supplier only)" required={false}/><Field name="fulfillmentOperationId" label="Operation UUID (optional)" required={false}/><Field name="splitGroupId" label="Split group UUID (optional)" required={false}/><Field name="sourceLocationId" label="Stock source UUID"/><Method name="fulfillmentMethod"/><Submit>Link workflow</Submit></form>
          <form action={receiveFulfillmentReturnAction} className="grid gap-3 rounded-lg bg-slate-50 p-4"><h3 className="font-semibold">Receive return to quarantine</h3><input type="hidden" name="returnTo" value={returnTo}/><Field name="linkedOrderId" label="Linked order UUID"/><Field name="locationId" label="Receiving location UUID"/><Field name="orderItemId" label="Order item UUID"/><Field name="destinationBatchId" label="Quarantined batch UUID"/><Field name="quantity" label="Integer quantity" type="number"/><Submit>Receive return</Submit></form>
        </div>
      </CardContent></Card> : null}
      </details>
    </>}
  </div></OperationsShell>;
}
