export type FulfillmentWorkspace = {
  id: string;
  name: string;
  slug: string;
  access: "platform" | "owner" | "staff";
  can_ship: boolean;
};

/** Keep the current task when changing workspace; never carry record IDs across clients. */
export function fulfillmentWorkspaceDestination(pathname: string, workspaceId: string) {
  const base = `/fulfillment/${encodeURIComponent(workspaceId)}`;
  if (["/fulfillment/packing/local", "/fulfillment/packing/confirmation", "/fulfillment/packing/recovery", "/fulfillment/packing/reviews", "/fulfillment/packing/prepare", "/fulfillment/packing/resume", "/fulfillment/packing/close"].includes(pathname)) return `${base}/orders`;
  if (pathname === "/fulfillment/provider") return `${base}/settings`;
  if (pathname === "/fulfillment/customers" || pathname === "/fulfillment/prices") return `${pathname}?client=${encodeURIComponent(workspaceId)}`;
  if (pathname === "/fulfillment/messages") return `/fulfillment/messages?client=${encodeURIComponent(workspaceId)}`;
  if (pathname === "/fulfillment/purchasing") return `/fulfillment/purchasing?client=${encodeURIComponent(workspaceId)}`;
  if (pathname === "/fulfillment/buyers/catalog") return `/fulfillment/buyers/catalog?client=${encodeURIComponent(workspaceId)}`;
  if (pathname === "/fulfillment/buyers/catalog/withdrawal") return `/fulfillment/buyers/catalog/withdrawal?client=${encodeURIComponent(workspaceId)}`;
  if (pathname === "/fulfillment/buyers/catalog/recovery") return `/fulfillment/buyers/catalog/recovery?client=${encodeURIComponent(workspaceId)}`;
  if (pathname === "/fulfillment/buyers/access") return `/fulfillment/buyers/access?client=${encodeURIComponent(workspaceId)}`;
  if (pathname === "/fulfillment/buyers/setup") return `/fulfillment/buyers/setup?client=${encodeURIComponent(workspaceId)}`;
  if (pathname === "/fulfillment/buyers/portal") return `/fulfillment/buyers/portal?client=${encodeURIComponent(workspaceId)}`;
  if (pathname === "/fulfillment/buyers/source") return `/fulfillment/buyers/source?client=${encodeURIComponent(workspaceId)}`;
  if (["/fulfillment/products/new", "/fulfillment/products/publication", "/fulfillment/products/pricing", "/fulfillment/products/specification"].includes(pathname)) return `/fulfillment/products?client=${encodeURIComponent(workspaceId)}`;
  if (["/fulfillment/access", "/fulfillment/inventory", "/fulfillment/pos", "/fulfillment/support", "/fulfillment/products", "/fulfillment/receiving", "/fulfillment/quality", "/fulfillment/output-quality", "/fulfillment/repack-work", "/fulfillment/repack-stage"].includes(pathname)) {
    return `${pathname}?client=${encodeURIComponent(workspaceId)}`;
  }
  const section = pathname.split("/")[3];
  return section && ["orders", "inventory", "shipments", "settings"].includes(section)
    ? `${base}/${section}`
    : base;
}

/** A restricted worker's login cannot turn an arbitrary next URL into broader access. */
export function fulfillmentSignInDestination({
  workspaces,
  hasPlatformAccess,
  hasMerchantAccess,
}: {
  workspaces: FulfillmentWorkspace[];
  hasPlatformAccess: boolean;
  hasMerchantAccess: boolean;
}) {
  if (hasPlatformAccess || hasMerchantAccess) return null;
  const assigned = workspaces.filter(
    (workspace) => workspace.access === "staff",
  );
  if (!assigned.length) return null;
  return assigned.length === 1
    ? `/fulfillment/${assigned[0].id}`
    : "/fulfillment";
}

export function fulfillmentProductSignInDestination({
  hasProductContext,
  hasPendingInvitation,
  hasPendingRelationship,
  hasPlatformAccess,
  hasMerchantAccess,
}: {
  hasProductContext: boolean;
  hasPendingInvitation: boolean;
  hasPendingRelationship: boolean;
  hasPlatformAccess: boolean;
  hasMerchantAccess: boolean;
}) {
  if (hasPlatformAccess || hasMerchantAccess) return null;
  if (hasPendingInvitation || hasPendingRelationship) return "/fulfillment/invitations";
  return hasProductContext ? "/fulfillment/access" : null;
}
