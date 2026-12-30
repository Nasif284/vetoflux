import type { WorkspaceConfig } from "../../domain/entities/workspace-config.entity.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import { ConfigFreshness } from "../../domain/services/config-freshness.ts";
import type { ILoadedConfigRepository } from "../ports/repositories/loaded-config.repository.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type {
  IGetWorkspaceConfig,
  IGetWorkspaceConfigInput,
} from "../ports/use-cases/get-workspace-config.use-case.port.ts";
import type { IRefreshWorkspaceConfig } from "../ports/use-cases/refresh-workspace-config.use-case.port.ts";

export class GetWorkspaceConfigUseCase implements IGetWorkspaceConfig {
  readonly #refresh: IRefreshWorkspaceConfig;
  readonly #loaded: ILoadedConfigRepository;
  readonly #clock: IClock;

  constructor(deps: {
    refresh: IRefreshWorkspaceConfig;
    loaded: ILoadedConfigRepository;
    clock: IClock;
  }) {
    this.#refresh = deps.refresh;
    this.#loaded = deps.loaded;
    this.#clock = deps.clock;
  }

  async execute(input: IGetWorkspaceConfigInput): Promise<WorkspaceConfig> {
    const usable = this.#usableConfig(input);
    if (usable !== null) {
      return usable;
    }
    let failure: unknown;
    try {
      await this.#refresh.execute({ ...input, onlyIfLoaded: false });
    } catch (error) {
      // Not final: the loaded config may still be within its limits, which the next line checks.
      failure = error;
    }
    const refreshed = this.#usableConfig(input);
    if (refreshed === null) {
      throw EdgeGatewayErrors.gatewayUnavailable(failure);
    }
    return refreshed;
  }

  #usableConfig({ workspaceId, minVersion }: IGetWorkspaceConfigInput): WorkspaceConfig | null {
    const loaded = this.#loaded.find(workspaceId);
    if (loaded === null) {
      return null;
    }
    const now = this.#clock.now();
    const isUsable =
      ConfigFreshness.isConfirmed(loaded.confirmedAt, now) &&
      ConfigFreshness.mayKeepOldConfig(loaded.newerFailedSince, now) &&
      minVersion?.isHigherThan(loaded.config.version) !== true;
    return isUsable ? loaded.config : null;
  }
}
