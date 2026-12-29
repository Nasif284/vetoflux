import { type CheckStatus } from "../../../domain/enums/check-status.enum.ts";
export interface IReadinessResult {
  ready: boolean;
  checks: Record<string, CheckStatus>;
}

export interface ICheckReadiness {
  execute(): Promise<IReadinessResult>;
}

export const CHECK_READINESS = Symbol("CheckReadiness");
