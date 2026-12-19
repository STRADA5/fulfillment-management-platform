"use client";

import { usePathname, useSearchParams } from "next/navigation";

function workspaceFromPath(pathname: string) {
  const match = pathname.match(/^\/fulfillment\/([0-9a-f-]{36})(?:\/|$)/i);
  return match?.[1] ?? null;
}

export function FulfillmentGlobalSearch() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const client = searchParams.get("client") ?? workspaceFromPath(pathname);

  return <div className="border-b border-slate-800 bg-slate-950 px-4 py-3 text-white sm:px-6">
    <form action="/fulfillment/products" method="get" role="search" className="mx-auto flex w-full max-w-7xl min-w-0 items-center gap-2">
      <label className="sr-only" htmlFor="fulfillment-global-search">Search products, SKUs, or family codes</label>
      {client ? <input type="hidden" name="client" value={client} /> : null}
      <input id="fulfillment-global-search" name="search" type="search" className="min-h-11 min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white placeholder:text-slate-400" placeholder="Search products, SKUs, or family codes" />
      <button type="submit" className="min-h-11 rounded-lg bg-cyan-300 px-4 text-sm font-semibold text-slate-950 hover:bg-cyan-200">Search</button>
    </form>
  </div>;
}
