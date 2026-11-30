import { resolveRequest, type RequestInput, type Resolution } from "./s4-resolution";

const notice = "Advisory only; not authorization or proof of native executability.";

export type S4Guidance =
  | Readonly<{ state: "UNAVAILABLE"; reason: Extract<Resolution, { state: "UNAVAILABLE" }>["reason"]; notice: string }>
  | Readonly<{ state: "CANDIDATE_ONLY"; candidate: Extract<Resolution, { state: "CANDIDATE_ONLY" }>["candidate"]; nativeExecutable: false; notice: string }>;

/** Logical candidate only: no native model override, dispatch, or authority. */
export function formatS4Guidance(input: RequestInput): S4Guidance {
  const result = resolveRequest(input);
  if (result.state === "UNAVAILABLE") return Object.freeze({ ...result, notice });
  return Object.freeze({ ...result, nativeExecutable: false, notice });
}
