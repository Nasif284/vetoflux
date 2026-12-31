import type { IToolLabels } from "../../../domain/entities/upstream.entity.ts";
import type { IPolicyBundle } from "../../../domain/entities/workspace-config.entity.ts";
import type { AgentEnvironment } from "../../../domain/enums/agent-environment.enum.ts";
import type { Verdict } from "../../../domain/enums/verdict.enum.ts";

/** What the session did before this call. Security: null means unknown, which counts as true. */
export interface ISessionFlags {
  readonly readPrivate: boolean | null;
  readonly readUntrusted: boolean | null;
}

/** Everything the verdict is based on. A call is only forwarded while all of it still holds. */
export interface IVerdictRequest {
  readonly requestId: string;
  readonly workspaceId: string;
  readonly agentId: string;
  readonly agentName: string;
  readonly agentEnvironment: AgentEnvironment;
  readonly upstreamId: string;
  readonly upstreamName: string;
  readonly toolId: string;
  readonly toolName: string;
  readonly toolLabels: IToolLabels;
  readonly arguments: Readonly<Record<string, unknown>> | null;
  readonly policyVersionId: string;
  readonly policyBundle: IPolicyBundle;
  /** The checked `x-vetoflux-session` value, if the agent sent one. */
  readonly sessionLabel: string | null;
  readonly sessionFlags: ISessionFlags;
}

export interface IVerdictClient {
  /** Security: only exactly `Verdicts.ALLOW` lets a call through; a rejection blocks it. */
  evaluate(request: IVerdictRequest): Promise<Verdict>;
}
