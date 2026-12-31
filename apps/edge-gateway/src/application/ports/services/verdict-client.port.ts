import type { Verdict } from "../../../domain/enums/verdict.enum.ts";

export interface IVerdictRequest {
  readonly workspaceId: string;
  readonly agentId: string;
  readonly upstreamId: string;
  readonly toolId: string;
  readonly toolName: string;
  readonly arguments: Readonly<Record<string, unknown>> | null;
  readonly policyVersionId: string;
  /** The checked `x-vetoflux-session` value, if the agent sent one. */
  readonly sessionLabel: string | null;
}

export interface IVerdictClient {
  /** Security: only exactly `Verdicts.ALLOW` lets a call through; a rejection blocks it. */
  evaluate(request: IVerdictRequest): Promise<Verdict>;
}
