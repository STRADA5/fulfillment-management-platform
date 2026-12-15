import { manualSections } from "./manual-content";

export { manualSections };
export const manualUpdated = "September 16, 2026";
export const manualRoles = [
  { id: "owner", title: "Business owner or client manager", description: "Set up your business, team, stock, and selling tools.", steps: [2, 4, 5, 6, 7, 8, 9, 10, 17, 20, 21] },
  { id: "provider", title: "Fulfillment company manager", description: "Manage your company, client relationships, and warehouse work.", steps: [2, 20, 3, 11, 12, 13, 18, 19, 21] },
  { id: "warehouse", title: "Warehouse team member", description: "Receive stock, work the queues, pack, and dispatch orders.", steps: [2, 3, 9, 10, 11, 12, 13, 18, 19, 21] },
  { id: "seller", title: "POS cashier or seller", description: "Create orders, confirm payment, and hand off fulfillment.", steps: [2, 14, 15, 16, 17, 19, 21] },
  { id: "rep", title: "Sales representative", description: "Understand your assigned stock and sales responsibilities.", steps: [2, 3, 10, 14, 16, 19, 21] },
  { id: "admin", title: "Platform administrator", description: "Support workspace setup, access, and operational exceptions.", steps: [2, 4, 5, 6, 7, 8, 10, 20, 21] },
  { id: "viewer", title: "Read-only viewer", description: "Understand workspace activity and know when to ask for help.", steps: [2, 3, 18, 21] },
];

export function findManualSections(query: string) {
  const words = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return manualSections.filter((section) => section.number > 1 && words.every((word) =>
    `${section.title} ${section.body}`.toLocaleLowerCase().includes(word),
  ));
}

/** Only pass a workspace returned by the authenticated workspace listing. */
export function manualAppHref(href: string, workspaceId?: string | null, sectionNumber?: number) {
  if (href.startsWith("#section-")) return href;
  if (!href.startsWith("/fulfillment")) return "#";
  const url = new URL(href, "https://local.invalid");
  if (workspaceId) {
    const base = `/fulfillment/${encodeURIComponent(workspaceId)}`;
    if (url.pathname === "/fulfillment") {
      return [18, 19].includes(sectionNumber ?? 0) ? `${base}/shipments` : sectionNumber === 20 ? `${base}/settings` : base;
    }
    if (["/fulfillment/inventory", "/fulfillment/pos", "/fulfillment/access", "/fulfillment/provider", "/fulfillment/support", "/fulfillment/billing"].includes(url.pathname)) {
      url.searchParams.set("client", workspaceId);
    }
  }
  return `${url.pathname}${url.search}${url.hash}`;
}
