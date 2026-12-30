import type { Agent, IGrant } from "../entities/agent.entity.ts";
import type { Upstream } from "../entities/upstream.entity.ts";
import type { WorkspaceConfig } from "../entities/workspace-config.entity.ts";
import type { KeyMode } from "../enums/key-mode.enum.ts";
import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";
import type { UpstreamName } from "../value-objects/upstream-name.value-object.ts";

export interface IAccessRulesDeps {
  /** Must run in constant time. */
  readonly sameBytes: (a: Uint8Array, b: Uint8Array) => boolean;
}

export interface IAccessRequest {
  readonly config: WorkspaceConfig;
  readonly agentId: string;
  readonly keyHash: Uint8Array;
  readonly keyMode: KeyMode;
  /** Null when the agent sent a malformed name; it is refused like an unknown one. */
  readonly upstreamName: UpstreamName | null;
  readonly now: Date;
}

export interface IAccess {
  readonly agent: Agent;
  readonly grant: IGrant;
  readonly upstream: Upstream;
}

/** Decides whether a key may reach an upstream. The config decides, not the key index. */
export class AccessRules {
  readonly #sameBytes: IAccessRulesDeps["sameBytes"];

  constructor(deps: IAccessRulesDeps) {
    this.#sameBytes = deps.sameBytes;
  }

  /** Throws KEY_INVALID or UPSTREAM_NOT_GRANTED. */
  check(request: IAccessRequest): IAccess {
    // Security: the key is checked first, so only a valid agent can learn about upstreams.
    const agent = this.#agentWithValidKey(request);
    const { config, upstreamName } = request;
    const upstream = upstreamName === null ? null : config.upstreamByName(upstreamName);
    const grant = upstream === null ? null : agent.grantFor(upstream.id);
    if (upstream === null || grant === null || !upstream.isRemoteMcp()) {
      throw EdgeGatewayErrors.upstreamNotGranted();
    }
    return { agent, grant, upstream };
  }

  #agentWithValidKey({ config, agentId, keyHash, keyMode, now }: IAccessRequest): Agent {
    const agent = config.agentById(agentId);
    if (!config.isActive() || agent?.isActive() !== true) {
      throw EdgeGatewayErrors.agentKeyInvalid();
    }
    const key = agent.keys.find(({ hash }) => this.#sameBytes(hash, keyHash));
    if (key?.mode !== keyMode || !isBeforeExpiry(key.expiresAt, now)) {
      throw EdgeGatewayErrors.agentKeyInvalid();
    }
    return agent;
  }
}

// Security: written as "still before", so an invalid `now` counts as expired.
function isBeforeExpiry(expiresAt: Date | null, now: Date): boolean {
  return expiresAt === null || now.getTime() < expiresAt.getTime();
}
