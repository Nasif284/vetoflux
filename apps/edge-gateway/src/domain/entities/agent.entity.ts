import type { AgentEnvironment } from "../enums/agent-environment.enum.ts";
import { AgentStatuses, type AgentStatus } from "../enums/agent-status.enum.ts";
import type { KeyMode } from "../enums/key-mode.enum.ts";
import type { ToolScope } from "../enums/tool-scope.enum.ts";
import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";

const KEY_HASH_BYTES = 32;

export interface IAgentKeyEntry {
  /** HMAC-SHA-256 of the full key. */
  readonly hash: Uint8Array;
  readonly mode: KeyMode;
  /** Null means the key does not expire. */
  readonly expiresAt: Date | null;
}

export interface IGrant {
  readonly upstreamId: string;
  readonly toolScope: ToolScope;
  readonly allowedToolNames: readonly string[];
}

export interface IAgentInput {
  readonly id: string;
  readonly name: string;
  readonly environment: AgentEnvironment;
  readonly status: AgentStatus;
  readonly keys: readonly IAgentKeyEntry[];
  readonly grants: readonly IGrant[];
}

export class Agent {
  readonly id: string;
  readonly name: string;
  readonly environment: AgentEnvironment;
  readonly status: AgentStatus;
  readonly keys: readonly IAgentKeyEntry[];
  readonly #grants: ReadonlyMap<string, IGrant>;

  private constructor(input: IAgentInput) {
    this.id = input.id;
    this.name = input.name;
    this.environment = input.environment;
    this.status = input.status;
    this.keys = Object.freeze(input.keys.map(checkedKey));
    this.#grants = grantsByUpstream(input.grants);
  }

  static create(input: IAgentInput): Agent {
    return new Agent(input);
  }

  isActive(): boolean {
    return this.status === AgentStatuses.ACTIVE;
  }

  grantFor(upstreamId: string): IGrant | null {
    return this.#grants.get(upstreamId) ?? null;
  }
}

function checkedKey({ hash, mode, expiresAt }: IAgentKeyEntry): IAgentKeyEntry {
  if (hash.length !== KEY_HASH_BYTES) {
    throw EdgeGatewayErrors.configInvalid("an agent key hash is not 32 bytes");
  }
  if (expiresAt !== null && Number.isNaN(expiresAt.getTime())) {
    throw EdgeGatewayErrors.configInvalid("an agent key expiry is not a valid date");
  }
  return Object.freeze({
    hash: Uint8Array.from(hash),
    mode,
    expiresAt: expiresAt === null ? null : new Date(expiresAt),
  });
}

function grantsByUpstream(grants: readonly IGrant[]): ReadonlyMap<string, IGrant> {
  const byUpstream = new Map<string, IGrant>();
  for (const { upstreamId, toolScope, allowedToolNames } of grants) {
    // Security: with two grants, the wider one could win by accident.
    if (byUpstream.has(upstreamId)) {
      throw EdgeGatewayErrors.configInvalid("an agent has two grants for one upstream");
    }
    byUpstream.set(
      upstreamId,
      Object.freeze({
        upstreamId,
        toolScope,
        allowedToolNames: Object.freeze([...allowedToolNames]),
      }),
    );
  }
  return byUpstream;
}
