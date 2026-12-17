import { type CheckStatus } from "../../../domain/enums/check-status.enum.ts";
export interface ReadinessResult {
  ready: boolean;
  checks: Record<string, CheckStatus>;
}

export interface CheckReadiness {
  execute(): Promise<ReadinessResult>;
}

export const CHECK_READINESS = Symbol("CheckReadiness");
