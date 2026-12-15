import { OperationsShell } from "@/components/fulfillment-operations/shell";
import { FulfillmentSupportGuide } from "@/components/fulfillment-operations/support-guide";
import { canSwitchFulfillmentWorkspaces } from "@/lib/fulfillment-access/client-capabilities";
import { listFulfillmentAccessContexts } from "@/lib/fulfillment-access/data";
import { getFulfillmentSession, listFulfillmentWorkspaces } from "@/lib/fulfillment-operations/data";

export default async function FulfillmentSupportPage({ searchParams }: {
  searchParams: Promise<{ client?: string; role?: string }>;
}) {
  const query = await searchParams;
  const [{ user }, workspaces, contexts] = await Promise.all([
    getFulfillmentSession(), listFulfillmentWorkspaces(), listFulfillmentAccessContexts(),
  ]);
  // Use only the authenticated list. A role choice or client query never grants access.
  const workspace = workspaces.find((item) => item.id === query.client) ?? (workspaces.length === 1 ? workspaces[0] : null);
  return <OperationsShell email={user.email ?? ""} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
    <FulfillmentSupportGuide workspaceId={workspace?.id} workspaceName={workspace?.name} initialRole={query.role} />
  </OperationsShell>;
}
