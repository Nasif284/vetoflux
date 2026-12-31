import type { WorkspaceConfig } from "../../domain/entities/workspace-config.entity.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import type { AccessRules } from "../../domain/services/access-rules.ts";
import { ConfigFreshness } from "../../domain/services/config-freshness.ts";
import { AgentKey } from "../../domain/value-objects/agent-key.value-object.ts";
import type { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import { UpstreamName } from "../../domain/value-objects/upstream-name.value-object.ts";
import type { IConfigRepository } from "../ports/repositories/config.repository.port.ts";
import type {
  IKeyIndexEntry,
  IKeyIndexRepository,
} from "../ports/repositories/key-index.repository.port.ts";
import type { IAgentKeyHasher } from "../ports/services/agent-key-hasher.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type {
  IAuthorizeAgent,
  IAuthorizeAgentInput,
  IAuthorizedAgent,
} from "../ports/use-cases/authorize-agent.use-case.port.ts";
import type { IGetWorkspaceConfig } from "../ports/use-cases/get-workspace-config.use-case.port.ts";

const MAX_KNOWN_KEYS = 10_000;

interface IKnownKey {
  readonly entry: IKeyIndexEntry;
  readonly readAt: Date;
  readonly usedVersion: ConfigVersion;
}

interface ILocatedAgent {
  readonly agentId: string;
  readonly config: WorkspaceConfig;
}

export class AuthorizeAgentUseCase implements IAuthorizeAgent {
  readonly #keyIndex: IKeyIndexRepository;
  readonly #configs: IConfigRepository;
  readonly #getConfig: IGetWorkspaceConfig;
  readonly #keyHasher: IAgentKeyHasher;
  readonly #rules: AccessRules;
  readonly #clock: IClock;
  // Security: only keys the index has confirmed, so guessed keys cannot fill or flush it.
  readonly #knownKeys = new Map<string, IKnownKey>();

  constructor(deps: {
    keyIndex: IKeyIndexRepository;
    configs: IConfigRepository;
    getConfig: IGetWorkspaceConfig;
    keyHasher: IAgentKeyHasher;
    rules: AccessRules;
    clock: IClock;
  }) {
    this.#keyIndex = deps.keyIndex;
    this.#configs = deps.configs;
    this.#getConfig = deps.getConfig;
    this.#keyHasher = deps.keyHasher;
    this.#rules = deps.rules;
    this.#clock = deps.clock;
  }

  async execute({ presentedKey, upstreamName }: IAuthorizeAgentInput): Promise<IAuthorizedAgent> {
    if (presentedKey === null) {
      throw EdgeGatewayErrors.agentKeyInvalid();
    }
    const key = AgentKey.parse(presentedKey);
    const keyHash = this.#keyHasher.hash(key);
    const { agentId, config } = await this.#locate(keyHash);
    const access = this.#rules.check({
      config,
      agentId,
      keyHash,
      keyMode: key.mode,
      // Security: parsed without throwing, so a malformed name is refused only after the key check.
      upstreamName: UpstreamName.parse(upstreamName),
      now: this.#clock.now(),
    });
    return { ...access, config };
  }

  async #locate(keyHash: Uint8Array): Promise<ILocatedAgent> {
    const id = Buffer.from(keyHash).toString("hex");
    const known = this.#knownKeys.get(id);
    if (known !== undefined && this.#isFresh(known)) {
      const config = await this.#configFor(known.entry);
      // Security: a new config may come with a revocation, so after a swap the index is read again.
      if (config.version.equals(known.usedVersion) && this.#isFresh(known)) {
        return { agentId: known.entry.agentId, config };
      }
    }
    return this.#readIndex(id, keyHash);
  }

  async #readIndex(id: string, keyHash: Uint8Array): Promise<ILocatedAgent> {
    // Security: the time before the read, so a slow answer never makes the lookup look fresher.
    const readAt = this.#clock.now();
    const entry = await this.#keyIndex.find(keyHash);
    if (entry === null) {
      await this.#forget(id);
      throw EdgeGatewayErrors.agentKeyInvalid();
    }
    const config = await this.#configFor(entry);
    this.#remember(id, { entry, readAt, usedVersion: config.version });
    return { agentId: entry.agentId, config };
  }

  async #forget(id: string): Promise<void> {
    const known = this.#knownKeys.get(id);
    if (known === undefined) {
      return;
    }
    // An emptied store says nothing about the key, so the agent must not think it was revoked.
    if ((await this.#configs.findCurrent(known.entry.workspaceId)) === null) {
      throw EdgeGatewayErrors.configInvalid("the key index and the current version are both gone");
    }
    this.#knownKeys.delete(id);
  }

  #remember(id: string, known: IKnownKey): void {
    // Deleted first, because set() alone would leave a known key at its old place in the order.
    this.#knownKeys.delete(id);
    this.#knownKeys.set(id, known);
    if (this.#knownKeys.size > MAX_KNOWN_KEYS) {
      const [oldest] = this.#knownKeys.keys();
      if (oldest !== undefined) {
        this.#knownKeys.delete(oldest);
      }
    }
  }

  #configFor({ workspaceId, configVersion }: IKeyIndexEntry): Promise<WorkspaceConfig> {
    return this.#getConfig.execute({ workspaceId, minVersion: configVersion });
  }

  #isFresh({ readAt }: IKnownKey): boolean {
    return ConfigFreshness.isKeyLookupFresh(readAt, this.#clock.now());
  }
}
