import type { WorkspaceConfig } from "../../domain/entities/workspace-config.entity.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import type { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import type { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
import type {
  IConfigPointer,
  IConfigRepository,
} from "../ports/repositories/config.repository.port.ts";
import type {
  ILoadedConfig,
  ILoadedConfigRepository,
} from "../ports/repositories/loaded-config.repository.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type {
  IRefreshWorkspaceConfig,
  IRefreshWorkspaceConfigInput,
} from "../ports/use-cases/refresh-workspace-config.use-case.port.ts";

export class RefreshWorkspaceConfigUseCase implements IRefreshWorkspaceConfig {
  readonly #configs: IConfigRepository;
  readonly #loaded: ILoadedConfigRepository;
  readonly #clock: IClock;
  readonly #running = new Map<string, Promise<void>>();

  constructor(deps: {
    configs: IConfigRepository;
    loaded: ILoadedConfigRepository;
    clock: IClock;
  }) {
    this.#configs = deps.configs;
    this.#loaded = deps.loaded;
    this.#clock = deps.clock;
  }

  async execute(input: IRefreshWorkspaceConfigInput): Promise<void> {
    const { workspaceId, minVersion, onlyIfLoaded } = input;
    if (onlyIfLoaded && this.#loaded.peek(workspaceId) === null) {
      return;
    }
    const running = this.#running.get(workspaceId.value);
    if (running !== undefined) {
      await running;
      if (this.#hasReached(workspaceId, minVersion)) {
        return;
      }
    }
    // The load joined above may have read `current` before minVersion was published.
    await (this.#running.get(workspaceId.value) ?? this.#start(workspaceId));
  }

  #hasReached(workspaceId: WorkspaceId, minVersion: ConfigVersion | null): boolean {
    if (minVersion === null) {
      return true;
    }
    const loaded = this.#loaded.peek(workspaceId);
    return loaded !== null && !minVersion.isHigherThan(loaded.config.version);
  }

  #start(workspaceId: WorkspaceId): Promise<void> {
    const run = this.#refresh(workspaceId).finally(() => {
      this.#running.delete(workspaceId.value);
    });
    this.#running.set(workspaceId.value, run);
    return run;
  }

  async #refresh(workspaceId: WorkspaceId): Promise<void> {
    const loaded = this.#loaded.peek(workspaceId);
    // Security: the time before the read, so a slow answer never makes the config look fresher.
    const confirmedAt = this.#clock.now();
    const pointer = await this.#currentPointer(workspaceId, loaded);
    if (loaded !== null && isSameBundle(loaded, pointer)) {
      this.#loaded.save({ ...loaded, confirmedAt });
      return;
    }
    try {
      const fresh = await this.#loadBundle(workspaceId, pointer, loaded);
      this.#loaded.save({ ...fresh, confirmedAt, newerFailedSince: null });
    } catch (error) {
      if (loaded !== null) {
        // Security: the first failure counts, so repeated ones cannot keep a revoked grant alive.
        const newerFailedSince = loaded.newerFailedSince ?? confirmedAt;
        this.#loaded.save({ ...loaded, confirmedAt, newerFailedSince });
      }
      throw error;
    }
  }

  async #currentPointer(
    workspaceId: WorkspaceId,
    loaded: ILoadedConfig | null,
  ): Promise<IConfigPointer> {
    const pointer = await this.#configs.findCurrent(workspaceId);
    if (pointer === null) {
      throw EdgeGatewayErrors.configInvalid("no current version is published");
    }
    // Security: an older config could bring back a revoked key or grant.
    if (loaded?.config.version.isHigherThan(pointer.version) === true) {
      throw EdgeGatewayErrors.configInvalid("the current version is lower than the loaded one");
    }
    return pointer;
  }

  async #loadBundle(
    workspaceId: WorkspaceId,
    pointer: IConfigPointer,
    loaded: ILoadedConfig | null,
  ): Promise<Pick<ILoadedConfig, "config" | "bundleHash">> {
    const config = await this.#findBundle(workspaceId, pointer);
    if (config !== null) {
      return { config, bundleHash: pointer.bundleHash };
    }
    // A replaced bundle is deleted after a while, so `current` may have moved on since the read.
    const newPointer = await this.#currentPointer(workspaceId, loaded);
    const newConfig = await this.#findBundle(workspaceId, newPointer);
    if (newConfig === null) {
      throw EdgeGatewayErrors.configInvalid("the current bundle is missing");
    }
    return { config: newConfig, bundleHash: newPointer.bundleHash };
  }

  async #findBundle(
    workspaceId: WorkspaceId,
    pointer: IConfigPointer,
  ): Promise<WorkspaceConfig | null> {
    const config = await this.#configs.findBundle(workspaceId, pointer);
    if (
      config !== null &&
      !(config.workspaceId.equals(workspaceId) && config.version.equals(pointer.version))
    ) {
      throw EdgeGatewayErrors.configInvalid("the bundle is for another workspace or version");
    }
    return config;
  }
}

// After a database restore, one version number can stand for other content, so the hash counts too.
function isSameBundle({ config, bundleHash }: ILoadedConfig, pointer: IConfigPointer): boolean {
  return config.version.equals(pointer.version) && bundleHash === pointer.bundleHash;
}
