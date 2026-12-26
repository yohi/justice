import * as z from "zod/v4";

export type SessionStateOptions = "DISABLED" | "ENABLED" | "CONFIG_INVALID";

const optionsSchema = z.strictObject({ enabled: z.boolean() });

/** Parses the `options.sessionState` plugin option. Only an explicit `enabled: true` enables it. Never throws. */
export function parseSessionStateOptions(raw: unknown): SessionStateOptions {
  if (raw === undefined) return "DISABLED";
  try {
    const parsed = optionsSchema.safeParse(raw);
    if (!parsed.success) return "CONFIG_INVALID";
    return parsed.data.enabled ? "ENABLED" : "DISABLED";
  } catch {
    return "CONFIG_INVALID";
  }
}
