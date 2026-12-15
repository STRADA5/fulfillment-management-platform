"use client";
import { WorkspaceButton, WorkspaceSelect, WorkspaceText } from "@/components/localization/workspace-language";
import { LanguagePreference } from "@/components/localization/language-preference";
import { WorkspaceLanguageSelector, workspaceLocales } from "@/components/localization/workspace-language";
// Adapted from Shane's phase7 AppShell/Sidebar; only scoped routes/session controls differ.
import { useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useFulfillmentUserCode } from "@/components/fulfillment-operations/identity";
import { signOut } from "@/app/(auth)/login/actions";
import { fulfillmentWorkspaceDestination, type FulfillmentWorkspace } from "@/lib/fulfillment-operations/routing";
import { PLATFORM_NAME } from "@/lib/platform-brand";
import {inventoryNavigation,isInventoryPath} from '@/lib/fulfillment-inventory/navigation';
import {MessageAlerts} from './message-alerts';
function OperationsShellContent({ canSwitchWorkspaces = false, clientView = false, children, email, platformAdmin = false, workspace, workspaces, providerWorkspace, }: {
    canSwitchWorkspaces?: boolean;
    clientView?: boolean;
    children: ReactNode;
    email: string;
    platformAdmin?: boolean;
    workspace: FulfillmentWorkspace | null;
    workspaces: FulfillmentWorkspace[];
    providerWorkspace?: {id:string;tenant_id:string;name:string};
}) {
    const userCode = useFulfillmentUserCode();
    const [navigationOpen, setNavigationOpen] = useState(false);
    const pathname = usePathname();
    const router = useRouter();
    const operationsWorkspace = providerWorkspace ? null : workspace ?? (workspaces.length === 1 ? workspaces[0] : null);
    const base = operationsWorkspace ? `/fulfillment/${operationsWorkspace.id}` : null;
    const chooseWorkspace = canSwitchWorkspaces && workspaces.length > 1 ? "/fulfillment#workspaces" : null;
    const clientQuery = operationsWorkspace ? `?client=${operationsWorkspace.id}` : "";
    const businessSettings = base ? `${base}/settings` : "/fulfillment#workspaces";
    const items = providerWorkspace ? [
        {label:"Dashboard",href:"/fulfillment"},
        {label:"Company clients",href:`/fulfillment/customers?provider=${providerWorkspace.id}`},
        {label:"Clients & pricing",href:`/fulfillment/clients?provider=${providerWorkspace.id}`},
        {label:"Selling prices",href:`/fulfillment/prices?client=${providerWorkspace.tenant_id}`},
        {label:"Cost worksheet",href:`/fulfillment/pricing?owner=${providerWorkspace.tenant_id}`},
        {label:"Team & clients",href:`/fulfillment/access?provider=${providerWorkspace.id}`},
    ] : clientView ? [
        { label: "Home", href: base ?? "/fulfillment" },
        { label: "Strada Inventory", href: `/fulfillment/purchasing${clientQuery}` },
        { label: `${operationsWorkspace?.name??'Company'} Inventory`, href: base ? `${base}/inventory` : null },
        { label: "Orders", href: base ? `${base}/orders` : null },
        { label: "Point of sale", href: `/fulfillment/pos${clientQuery}` },
        {label:"Selling prices",href:`/fulfillment/prices${clientQuery}`},
        { label: "Customers", href: `/fulfillment/customers${clientQuery}` },
        { label: "Messages", href: `/fulfillment/messages${clientQuery}` },
        { label: "Shipments", href: base ? `${base}/shipments` : null },
    ] : [
        { label: "Dashboard", href: base ?? "/fulfillment" },
        { label: "Orders", href: base ? `${base}/orders` : chooseWorkspace },
        { label: "Point of sale", href: `/fulfillment/pos${clientQuery}` },
        { label: "Selling prices", href: `/fulfillment/prices${clientQuery}` },
        { label: "Customers", href: `/fulfillment/customers${clientQuery}` },
        { label: "Inventory", href: base ? `${base}/inventory` : "/fulfillment/inventory" },
        { label: "Purchasing", href: `/fulfillment/purchasing${clientQuery}` },
        { label: "Shipments", href: base ? `${base}/shipments` : chooseWorkspace },
        { label: "Messages", href: `/fulfillment/messages${clientQuery}` },
    ];
    const inventoryItems=inventoryNavigation({tenant:providerWorkspace?.tenant_id??operationsWorkspace?.id,provider:providerWorkspace?.id,clientView});
    const mainItems=items.filter(item=>!['Selling prices','Cost worksheet','Inventory','Purchasing','Strada Inventory',`${operationsWorkspace?.name??'Company'} Inventory`].includes(item.label));
    const settingsPage = pathname.endsWith("/settings") || ["/fulfillment/account", "/fulfillment/provider", "/fulfillment/access", "/fulfillment/platform", "/fulfillment/pos", "/fulfillment/support", "/fulfillment/buyers", "/fulfillment/output-quality", "/fulfillment/repack-work", "/fulfillment/repack-stage"].includes(pathname);
    const settingsLink = "block rounded-lg px-3 py-2.5 text-sm text-slate-300 hover:bg-slate-800 hover:text-white";
    return (<div className="strada-fulfillment min-h-screen">
      {navigationOpen && (<WorkspaceButton aria-label="Close navigation" className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden" onClick={() => setNavigationOpen(false)}/>)}
      <aside className={`${navigationOpen ? "translate-x-0" : "-translate-x-full"} fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-slate-800 bg-slate-950 text-white transition-transform lg:translate-x-0`}>
        <div className="border-b border-slate-800 px-6 py-6">
          <Link href={base ?? "/fulfillment"} aria-label={`${PLATFORM_NAME} fulfillment operations`} className="flex items-center gap-3">
            <Image src="/brand/fulfillment-dna.png" alt="" width={48} height={48}/>
            <span className="text-xl font-semibold tracking-wide">
              {PLATFORM_NAME}
              <small className="block text-xs tracking-widest"><WorkspaceText text="FULFILLMENT OPERATIONS"/></small>
            </span>
          </Link>
        </div>
        <nav aria-label="Fulfillment navigation" className="flex-1 space-y-1 overflow-y-auto p-4">
          <details open={isInventoryPath(pathname)} className="rounded-lg border border-slate-800"><summary className="min-h-11 cursor-pointer rounded-lg px-3 py-3 text-sm font-medium"><WorkspaceText text="Inventory"/></summary><div className="space-y-1 pb-2 pl-3">{inventoryItems.map(item=><Link key={item.label} href={item.href} aria-current={pathname===item.href.split('?')[0]?'page':undefined} onClick={()=>setNavigationOpen(false)} className={`block min-h-11 rounded-lg px-3 py-3 text-sm ${pathname===item.href.split('?')[0]?'bg-white text-slate-950':'text-slate-300 hover:bg-slate-800'}`}><WorkspaceText text={item.label}/></Link>)}</div></details>
          {mainItems.map((item) => item.href ? (<Link key={item.label} href={item.href} aria-current={pathname === item.href.split("?")[0] ? "page" : undefined} onClick={() => setNavigationOpen(false)} className={`block rounded-lg px-3 py-2.5 text-sm font-medium transition ${pathname === item.href.split("?")[0] ? "bg-white text-slate-950" : "text-slate-300 hover:bg-slate-800 hover:text-white"}`}>
              {<WorkspaceText text={item.label}/>}
            </Link>) : <span key={item.label} aria-disabled="true" aria-describedby="workspace-needed" className="block px-3 py-2.5 text-sm text-slate-500">{<WorkspaceText text={item.label}/>}</span>)}
          {!base && !chooseWorkspace ? <p id="workspace-needed" className="px-3 py-2 text-xs leading-relaxed text-slate-500"><WorkspaceText text="Orders and shipments become available with an assigned order workspace."/></p> : null}
          <Link href={providerWorkspace?`/fulfillment/quotes?client=${providerWorkspace.tenant_id}`:operationsWorkspace?`/fulfillment/quotes?client=${operationsWorkspace.id}`:'/fulfillment/quotes'} aria-current={pathname==='/fulfillment/quotes'?'page':undefined} onClick={()=>setNavigationOpen(false)} className="block rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white">Quotes</Link>
          <Link href={providerWorkspace?`/fulfillment/invoices?client=${providerWorkspace.tenant_id}`:operationsWorkspace?`/fulfillment/invoices?client=${operationsWorkspace.id}`:'/fulfillment/invoices'} aria-current={pathname.startsWith('/fulfillment/invoices')?'page':undefined} onClick={()=>setNavigationOpen(false)} className="block rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white">Invoices</Link>
          {clientView ? <Link href={businessSettings} className="!mt-6 block border-t border-slate-800 px-3 py-3 text-sm font-medium"><WorkspaceText text="Company settings"/></Link> : null}
          <details key={pathname} open={!clientView && settingsPage} className="!mt-6 border-t border-slate-800 pt-4">
            <summary className="cursor-pointer rounded-lg px-3 py-2.5 text-sm font-medium">{clientView ? <WorkspaceText text="Advanced tools"/> : <WorkspaceText text="Settings"/>}</summary>
            <div className="mt-1 space-y-1 pl-3">
              <Link className={settingsLink} href="/fulfillment/account" onClick={()=>setNavigationOpen(false)}>Account</Link>
              <Link className={`${settingsLink} ${pathname === businessSettings ? "bg-white font-semibold text-slate-950" : ""}`} href={businessSettings} aria-current={pathname === businessSettings ? "page" : undefined} onClick={() => setNavigationOpen(false)}><WorkspaceText text="Business settings"/></Link>
              <Link className={settingsLink} href={`/fulfillment/access${clientQuery}`} onClick={() => setNavigationOpen(false)}><WorkspaceText text="Team & clients"/></Link>
              {base ? <Link className={settingsLink} href={`/fulfillment/inventory${clientQuery}`} onClick={() => setNavigationOpen(false)}><WorkspaceText text="Warehouse setup"/></Link> : null}
              {base ? <Link className={settingsLink} href={`/fulfillment/output-quality${clientQuery}`} onClick={() => setNavigationOpen(false)}><WorkspaceText text="Repack output quality"/></Link> : null}
              {base ? <Link className={settingsLink} href={`/fulfillment/repack-work${clientQuery}`} onClick={() => setNavigationOpen(false)}><WorkspaceText text="Held repack work"/></Link> : null}
              {base ? <Link className={settingsLink} href={`/fulfillment/repack-stage${clientQuery}`} onClick={() => setNavigationOpen(false)}><WorkspaceText text="Plan repack work"/></Link> : null}
              <Link className={settingsLink} href="/fulfillment/assembly" onClick={() => setNavigationOpen(false)}><WorkspaceText text="Assembly and quality review"/></Link>
              {base ? <Link className={settingsLink} href={`/fulfillment/buyers?client=${operationsWorkspace?.id ?? ""}`} onClick={() => setNavigationOpen(false)}><WorkspaceText text="Customer portal"/></Link> : null}
              {base ? <Link className={settingsLink} href={`/fulfillment/backorders${clientQuery}`} onClick={() => setNavigationOpen(false)}><WorkspaceText text="Manage backorders"/></Link> : null}
              {base ? <Link className={settingsLink} href={`/fulfillment/payments${clientQuery}`} onClick={() => setNavigationOpen(false)}><WorkspaceText text="Payment setup"/></Link> : null}
              <Link className={settingsLink} href="/install" onClick={() => setNavigationOpen(false)}><WorkspaceText text="Install on phone or tablet"/></Link>
              <Link className={settingsLink} href={`/fulfillment/provider${clientQuery}`} onClick={() => setNavigationOpen(false)}><WorkspaceText text="Fulfillment company"/></Link>
              <Link className={`${settingsLink} ${pathname === "/fulfillment/support" ? "bg-white font-semibold text-slate-950" : ""}`} href={`/fulfillment/support${clientQuery}`} aria-current={pathname === "/fulfillment/support" ? "page" : undefined} onClick={() => setNavigationOpen(false)}><WorkspaceText text="Support"/></Link>
              {(platformAdmin || workspace?.access === "platform") && (<details className="pt-2">
                  <summary className="cursor-pointer rounded-lg px-3 py-2.5 text-sm text-slate-300"><WorkspaceText text="Platform administration"/></summary>
                  <Link className={settingsLink} href="/fulfillment/access"><WorkspaceText text="Provider accounts"/></Link>



                </details>)}
            </div>
          </details>
          {!clientView && workspace?.access === "owner" && (<Link className="mt-6 block rounded-lg px-3 py-2.5 text-sm text-slate-300" href="/dashboard"><WorkspaceText text="Business management"/></Link>)}
        </nav>
      </aside>
      <div className="lg:pl-72">
        <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2 sm:px-6">
          <div className="flex min-w-0 w-full items-center gap-3 sm:w-auto sm:flex-1">
            <WorkspaceButton type="button" aria-label="Open navigation" aria-expanded={navigationOpen} onClick={() => setNavigationOpen(true)} className="rounded-md border border-slate-300 px-3 py-2 text-sm lg:hidden"><WorkspaceText text="Menu"/></WorkspaceButton>
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500"><WorkspaceText text="Workspace"/></p>
              {providerWorkspace?<div><p className="text-sm font-semibold text-slate-900">{providerWorkspace.name}</p><Link href="/fulfillment#workspaces" className="text-xs text-slate-700 underline"><WorkspaceText text="Switch workspace"/></Link></div>:canSwitchWorkspaces && workspaces.length > 0 ? (<WorkspaceSelect aria-label="Operations workspace" value={operationsWorkspace?.id ?? ""} onChange={(event) => router.push(fulfillmentWorkspaceDestination(pathname, event.target.value))} className="min-h-11 max-w-40 rounded border border-slate-300 px-2 py-2 text-sm sm:max-w-64">
                  <option value="" disabled><WorkspaceText text="Choose workspace"/></option>
                  {workspaces.map((w) => (<option key={w.id} value={w.id}>
                      {w.name}
                    </option>))}
                </WorkspaceSelect>) : (<p className="truncate text-sm font-semibold text-slate-900">
                  {operationsWorkspace?.name ?? "Fulfillment operations"}
                </p>)}
            </div>
          </div>
          <MessageAlerts/><WorkspaceLanguageSelector /><details className="relative">
            <summary className="cursor-pointer list-none rounded-lg px-3 py-2 text-right">
              <span className="block text-sm font-semibold text-slate-900">
                {providerWorkspace ? <WorkspaceText text="Fulfillment manager"/> : clientView ? <WorkspaceText text="Company team"/> : platformAdmin || workspace?.access === "platform"
            ? <WorkspaceText text="Platform admin"/> : operationsWorkspace?.access === "staff"
            ? <WorkspaceText text="Fulfillment staff"/> : operationsWorkspace?.access === "owner" ? <WorkspaceText text="Workspace team"/> : <WorkspaceText text="Account"/>}
              </span>
              <span className="hidden text-xs text-slate-500 sm:block">
                {email}
              </span>
            </summary>
            <div className="absolute right-0 mt-2 w-48 rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
              {userCode ? <p className="border-b border-slate-200 px-3 py-2 text-sm"><WorkspaceText text="Your user code "/><strong className="block font-mono">{userCode}</strong></p> : null}
              <form action={signOut}>
                <WorkspaceButton type="submit" className="w-full rounded-md px-3 py-2 text-left text-sm"><WorkspaceText text="Sign out"/></WorkspaceButton>
              </form>
            </div>
          </details>
        </header>
        <main className="p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>);
}
export function OperationsShell(props: Parameters<typeof OperationsShellContent>[0]) { return <LanguagePreference allowedLocales={workspaceLocales}><OperationsShellContent {...props}/></LanguagePreference>; }
