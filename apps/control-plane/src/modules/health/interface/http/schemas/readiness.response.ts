import type { CheckStatus } from "../../../application/use-cases/check-readiness.use-case.ts";

export interface LivenessResponse {
  status: "ok" | "draining";
}

export interface ReadinessResponse {
  status: "ready";
  /** Check name → status; names only, never error text, hosts or versions. */
  checks: Record<string, CheckStatus>;
}
