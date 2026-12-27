import * as z from "zod/v4";

export type FollowOptions = "DISABLED" | "ENABLED" | "CONFIG_INVALID";

const optionsSchema = z.strictObject({ enabled: z.boolean() });

/** Parses the `options.followSessionMove` plugin option. Only `enabled: true` enables it. Never throws. */
export function parseFollowSessionMoveOptions(raw: unknown): FollowOptions {
  if (raw === undefined) return "DISABLED";
  try {
    const parsed = optionsSchema.safeParse(raw);
    if (!parsed.success) return "CONFIG_INVALID";
    return parsed.data.enabled ? "ENABLED" : "DISABLED";
  } catch {
    return "CONFIG_INVALID";
  }
}
