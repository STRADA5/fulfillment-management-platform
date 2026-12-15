import type { z } from "zod";
import type { FulfillmentInventoryConfigurationSchema } from "@/lib/fulfillment-inventory/contracts";
import type { FulfillmentAccessManagementSchema } from "@/lib/fulfillment-access/contracts";
import { saveFulfillmentLocationAssignmentAction } from "./actions";

type Configuration = z.infer<typeof FulfillmentInventoryConfigurationSchema>;
type Team = z.infer<typeof FulfillmentAccessManagementSchema>;
const roles = [["viewer", "Viewer"], ["receiver", "Receiver"], ["operator", "Operator"], ["manager", "Manager"]] as const;
const fieldClass = "min-h-11 rounded-md border border-slate-400 px-2";

export function WarehouseAssignments({ configuration, team, returnTo }: {
  configuration: Configuration;
  team: Team | null;
  returnTo: string;
}) {
  const members = team?.members.filter((member) => member.status === "active") ?? [];

  return (
    <section className="mt-8 rounded-lg border border-slate-400 p-4" aria-labelledby="location-access-heading">
      <h2 id="location-access-heading" className="text-lg font-semibold">Staff location assignments</h2>
      <p className="mt-1 text-sm">Choose a location to assign staff or update their role there.</p>
      {!team && <p className="mt-3 text-sm">Staff access settings are unavailable to your account.</p>}
      {team && configuration.locations.length === 0 && <p className="mt-3 text-sm">Create a location to assign staff.</p>}
      {team && configuration.locations.map((location) => {
        const assignments = location.assignments.filter((assignment) => assignment.membership_scope === team.scope_kind);
        const available = members.filter((member) => !assignments.some((assignment) => assignment.membership_id === member.id));
        return (
          <details key={location.id} className="mt-3 rounded-md border border-slate-400 p-3">
            <summary className="cursor-pointer font-medium">{location.name} · {location.code}</summary>
            {assignments.map((assignment) => {
              const member = team.members.find((entry) => entry.id === assignment.membership_id);
              return (
                <div key={assignment.id} className="mt-3 border-t border-slate-400 pt-3">
                  <p className="break-all text-sm font-medium">
                    {member?.email ?? "Former staff member"} · {roles.find(([value]) => value === assignment.role)?.[1] ?? "Picker"} · {assignment.status}
                  </p>
                  {member?.status === "active" && location.status === "active" ? (
                    <AssignmentForm returnTo={returnTo} location={location} membershipId={member.id}
                      role={assignment.role} status={assignment.status} version={assignment.version} />
                  ) : null}
                </div>
              );
            })}
            {location.status === "active" && available.length > 0 && (
              <AssignmentForm returnTo={returnTo} location={location} available={available} />
            )}
            {location.status !== "active" && <p className="mt-3 text-sm">This location is disabled.</p>}
            {location.status === "active" && !assignments.length && !available.length && (
              <p className="mt-3 text-sm">Add staff to this workspace before assigning them to a location.</p>
            )}
          </details>
        );
      })}
    </section>
  );
}

function AssignmentForm({ returnTo, location, membershipId, available, role = "viewer", status = "active", version }: {
  returnTo: string;
  location: Configuration["locations"][number];
  membershipId?: string;
  available?: Team["members"];
  role?: Configuration["locations"][number]["assignments"][number]["role"];
  status?: "active" | "disabled";
  version?: number;
}) {
  return (
    <form action={saveFulfillmentLocationAssignmentAction} className="mt-3 flex flex-wrap items-end gap-3">
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="locationId" value={location.id} />
      <input type="hidden" name="scopeKind" value={location.scope_kind} />
      <input type="hidden" name="requestId" value={crypto.randomUUID()} />
      <input type="hidden" name="version" value={version ?? ""} />
      {membershipId ? <input type="hidden" name="membershipId" value={membershipId} /> : (
        <label className="grid min-w-0 gap-1 text-sm">Staff member
          <select name="membershipId" required defaultValue="" className={fieldClass}>
            <option value="" disabled>Choose staff</option>
            {available?.map((member) => <option key={member.id} value={member.id}>{member.email}</option>)}
          </select>
        </label>
      )}
      <label className="grid gap-1 text-sm">Location role
        <select name="role" required defaultValue={role === "picker" ? "" : role} className={fieldClass}>
          {role === "picker" && <option value="" disabled>Choose role (formerly Picker)</option>}
          {roles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {version ? (
        <label className="grid gap-1 text-sm">Status
          <select name="status" defaultValue={status} className={fieldClass}>
            <option value="active">Active</option>
            <option value="disabled">Disabled</option>
          </select>
        </label>
      ) : <input type="hidden" name="status" value="active" />}
      <button type="submit" className="min-h-11 rounded-md bg-cyan-300 px-3 text-sm font-semibold text-slate-950">
        {version ? "Save assignment" : "Assign staff"}
      </button>
    </form>
  );
}
