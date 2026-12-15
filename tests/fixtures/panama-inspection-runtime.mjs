import { isDeepStrictEqual } from "node:util";

const id = (suffix) => `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`;
export const panamaScope = {
  projectRef: "abcdefghijklmnopqrst", ownerUserId: id(99), stockOwnerId: id(8400),
  providerId: id(8401), relationshipId: id(8402), locationId: id(8403),
  inspectorUserId: id(8404), membershipId: id(8405), membershipVersion: 3,
  assignmentId: id(8406), assignmentVersion: 4, requestId: id(8407),
};
export const receivingScope = { membershipId: id(8411), membershipVersion: 1, requestId: id(8412) };
export const qualityManagerScope = { assignmentId: id(8413), assignmentVersion: 1, requestId: id(8414), receiptId: id(8415) };

export function panamaInspectionRuntime() {
  const s = panamaScope;
  let grants = 0;
  let reads = 0;
  let lastGrantRead = 0;
  let receivedAssignment = false;
  const receiver = { id: qualityManagerScope.assignmentId, membership_scope: "provider", membership_id: receivingScope.membershipId,
    role: "receiver", status: "active", version: 1 };
  const assignment = (version) => ({ id: s.assignmentId, membership_scope: "provider", membership_id: s.membershipId,
    role: "viewer", status: "active", version });
  return (name, payload, reply) => {
    if (name === "list_fulfillment_access_contexts") return reply({
      platform_admin: false, platform_capabilities: [],
      providers: [{ id: s.providerId, tenant_id: id(8408), name: "Strada Fulfillment", account_kind: "external",
        status: "active", role: "provider_manager", membership_version: 1, capabilities: [] }],
      clients: [{ relationship_id: s.relationshipId, provider_id: s.providerId, client_tenant_id: s.stockOwnerId,
        name: "Strada Vitality", status: "active", role: "client_owner", membership_version: 1, capabilities: [] }],
    });
    if (name === "read_fulfillment_access_management" && payload.p_provider === s.providerId) return reply({
      scope_kind: "provider", scope_id: s.providerId, scope_name: "Strada Fulfillment", entitlement: null,
      invitations: [], members: [{ id: s.membershipId, user_id: s.inspectorUserId, email: "inspector@example.invalid",
        role: "warehouse_staff", status: "active", version: s.membershipVersion },
        { id: receivingScope.membershipId, user_id: s.ownerUserId, email: "owner@example.invalid",
          role: "provider_manager", status: "active", version: receivingScope.membershipVersion }],
      relationships: [{ id: s.relationshipId, scope_tenant_id: s.stockOwnerId, workspace_name: "Strada Vitality",
        status: "active", version: 1, provider_status: "active", services: [{ service_key: "fulfillment", status: "enabled" }] }],
    });
    if (name === "read_fulfillment_inventory_configuration" && payload.p_provider === s.providerId) {
      reads++;
      return reply({ mappings: [], locations: [{
        id: s.locationId, scope_kind: "provider", provider_id: s.providerId, client_tenant_id: null,
        kind: "warehouse", code: "PCB-1", name: "Synthetic location", status: "active", timezone: "America/Chicago",
        version: 1, address_name: "Synthetic location", city: "Example City", region: "FL", country_code: "US",
        assignments: [assignment(s.assignmentVersion + (grants === 2 ? 1 : 0)), ...(receivedAssignment ? [receiver] : [])],
      }] });
    }
    if (name === "set_fulfillment_location_assignment") {
      if (receivedAssignment && receiver.role === "receiver" && isDeepStrictEqual(payload, {
        p_location: s.locationId, p_membership_scope: "provider", p_membership: receivingScope.membershipId,
        p_role: "manager", p_status: "active", p_expected_version: qualityManagerScope.assignmentVersion,
        p_request: qualityManagerScope.requestId,
      })) {
        receiver.role = "manager";
        receiver.version++;
        return reply({ code: "57014", message: "Synthetic Manager response unavailable" }, 500);
      }
      if (receivedAssignment || !isDeepStrictEqual(payload, {
        p_location: s.locationId, p_membership_scope: "provider", p_membership: receivingScope.membershipId,
        p_role: "receiver", p_status: "active", p_expected_version: null, p_request: receivingScope.requestId,
      })) return reply({ code: "42501", message: "Synthetic receiving assignment escaped its approved scope" }, 403);
      receivedAssignment = true;
      // The assignment commits, but the response is lost. The UI must recover by reading it.
      return reply({ code: "57014", message: "Synthetic response unavailable" }, 500);
    }
    if (name !== "set_shared_stock_inspection_delegation") return null;
    if (grants === 2 || reads <= lastGrantRead || !isDeepStrictEqual(payload, {
      p_owner: s.stockOwnerId, p_assignment: s.assignmentId, p_enabled: true, p_expected_version: null, p_request: s.requestId,
    })) return reply({ code: "42501", message: "Synthetic grant escaped its approved scope" }, 403);
    grants++;
    lastGrantRead = reads;
    // Simulate a committed first request whose returned proof cannot be trusted.
    // The same request key gets the original, matching proof on retry.
    return reply({ delegation_id: id(8409), owner_id: s.stockOwnerId, provider_id: s.providerId,
      location_id: grants === 1 ? id(8410) : s.locationId, membership_id: s.membershipId,
      assignment_id: s.assignmentId, enabled: true, version: 1 });
  };
}

