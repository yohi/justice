import * as z from "zod/v4";
import { s4IdSchema } from "../s4-registry";

export const DELEGATION_ROLES = Object.freeze(["explorer", "implementer", "task-reviewer", "final-reviewer"] as const);
export type DelegationRole = (typeof DELEGATION_ROLES)[number];

export type DelegationOptions =
  | Readonly<{ state: "DISABLED" }>
  | Readonly<{ state: "CONFIG_INVALID" }>
  | Readonly<{ state: "ENABLED"; roles: ReadonlyMap<DelegationRole, readonly string[]> }>;

const roleValue = z.union([s4IdSchema, z.array(s4IdSchema).min(1).max(4)]);
const rolesSchema = z.strictObject({
  explorer: roleValue.optional(),
  implementer: roleValue.optional(),
  "task-reviewer": roleValue.optional(),
  "final-reviewer": roleValue.optional(),
});
const optionsSchema = z.strictObject({
  enabled: z.boolean(),
  roles: rolesSchema.optional(),
});

const DISABLED: DelegationOptions = Object.freeze({ state: "DISABLED" });
const CONFIG_INVALID: DelegationOptions = Object.freeze({ state: "CONFIG_INVALID" });

/** Parses the `options.delegation` plugin option. Never throws. */
export function parseDelegationOptions(raw: unknown): DelegationOptions {
  if (raw === undefined) return DISABLED;
  try {
    const parsed = optionsSchema.safeParse(raw);
    if (!parsed.success) return CONFIG_INVALID;
    if (!parsed.data.enabled) return DISABLED;
    const roles = new Map<DelegationRole, readonly string[]>();
    for (const role of DELEGATION_ROLES) {
      const value = parsed.data.roles?.[role];
      if (value === undefined) continue;
      roles.set(role, Object.freeze(typeof value === "string" ? [value] : [...value]));
    }
    return Object.freeze({ state: "ENABLED", roles });
  } catch {
    return CONFIG_INVALID;
  }
}
