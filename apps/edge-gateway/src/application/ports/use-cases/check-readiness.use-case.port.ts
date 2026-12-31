import type { CheckStatus } from "../../../domain/enums/check-status.enum.ts";

export interface IReadinessResult {
  readonly ready: boolean;
  readonly checks: {
    readonly redis: CheckStatus;
    readonly subscription: CheckStatus;
  };
}

export interface ICheckReadiness {
  /** Never throws: a check that fails or hangs is reported as failed. */
  execute(): Promise<IReadinessResult>;
}

export const CHECK_READINESS = Symbol("CheckReadiness");
