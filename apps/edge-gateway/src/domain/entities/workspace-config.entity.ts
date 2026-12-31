import { WorkspaceStatuses, type WorkspaceStatus } from "../enums/workspace-status.enum.ts";
import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";
import type { ConfigVersion } from "../value-objects/config-version.value-object.ts";
import type { UpstreamName } from "../value-objects/upstream-name.value-object.ts";
import type { WorkspaceId } from "../value-objects/workspace-id.value-object.ts";
import type { Agent } from "./agent.entity.ts";
import type { Upstream } from "./upstream.entity.ts";

/** The published policy as S2 reads it. The gateway only passes it on. */
export interface IPolicyBundle {
  /** SHA-256 of `bytes`. */
  readonly hash: Uint8Array;
  readonly bytes: Uint8Array;
}

export interface IWorkspaceConfigInput {
  readonly workspaceId: WorkspaceId;
  readonly version: ConfigVersion;
  readonly status: WorkspaceStatus;
  readonly policyVersionId: string | null;
  readonly policyBundle: IPolicyBundle | null;
  readonly agents: readonly Agent[];
  readonly upstreams: readonly Upstream[];
}

/** One workspace's published config at one version. It never changes; a new version replaces it. */
export class WorkspaceConfig {
  readonly workspaceId: WorkspaceId;
  readonly version: ConfigVersion;
  readonly status: WorkspaceStatus;
  readonly policyVersionId: string | null;
  readonly policyBundle: IPolicyBundle | null;
  readonly #agentsById: ReadonlyMap<string, Agent>;
  readonly #upstreamsByName: ReadonlyMap<string, Upstream>;

  private constructor(input: IWorkspaceConfigInput) {
    this.workspaceId = input.workspaceId;
    this.version = input.version;
    this.status = input.status;
    this.policyVersionId = input.policyVersionId;
    this.policyBundle = input.policyBundle === null ? null : copyOfPolicy(input.policyBundle);
    this.#agentsById = uniqueBy(input.agents, (agent) => agent.id, "two agents have one id");
    this.#upstreamsByName = uniqueBy(
      input.upstreams,
      (upstream) => upstream.name,
      "two upstreams have one name",
    );
  }

  static create(input: IWorkspaceConfigInput): WorkspaceConfig {
    uniqueBy(input.upstreams, (upstream) => upstream.id, "two upstreams have one id");
    return new WorkspaceConfig(input);
  }

  isActive(): boolean {
    return this.status === WorkspaceStatuses.ACTIVE;
  }

  hasPublishedPolicy(): boolean {
    return this.policyVersionId !== null && this.policyVersionId !== "";
  }

  agentById(id: string): Agent | null {
    return this.#agentsById.get(id) ?? null;
  }

  upstreamByName(name: UpstreamName): Upstream | null {
    return this.#upstreamsByName.get(name.value) ?? null;
  }
}

function copyOfPolicy({ hash, bytes }: IPolicyBundle): IPolicyBundle {
  return Object.freeze({ hash: Uint8Array.from(hash), bytes: Uint8Array.from(bytes) });
}

// Security: a duplicate would make it unclear which entry's rights apply, so nothing is loaded.
function uniqueBy<Item>(
  items: readonly Item[],
  keyOf: (item: Item) => string,
  problem: string,
): ReadonlyMap<string, Item> {
  const byKey = new Map(items.map((item) => [keyOf(item), item]));
  if (byKey.size !== items.length) {
    throw EdgeGatewayErrors.configInvalid(problem);
  }
  return byKey;
}
