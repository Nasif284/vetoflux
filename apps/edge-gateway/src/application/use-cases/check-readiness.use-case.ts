import { CheckStatuses, type CheckStatus } from "../../domain/enums/check-status.enum.ts";
import type { IReadinessProbe } from "../ports/services/readiness-probe.port.ts";
import type {
  ICheckReadiness,
  IReadinessResult,
} from "../ports/use-cases/check-readiness.use-case.port.ts";

export class CheckReadinessUseCase implements ICheckReadiness {
  readonly #probe: IReadinessProbe;
  readonly #timeoutMs: number;

  constructor(deps: { probe: IReadinessProbe; timeoutMs: number }) {
    if (!Number.isInteger(deps.timeoutMs) || deps.timeoutMs <= 0) {
      throw new Error("CheckReadiness: timeoutMs must be a positive integer");
    }
    this.#probe = deps.probe;
    this.#timeoutMs = deps.timeoutMs;
  }

  async execute(): Promise<IReadinessResult> {
    const redis = await this.#checkRedis();
    const subscription = this.#checkSubscription();
    const ready = redis === CheckStatuses.OK && subscription === CheckStatuses.OK;
    return { ready, checks: { redis, subscription } };
  }

  async #checkRedis(): Promise<CheckStatus> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<CheckStatus>((resolve) => {
      timer = setTimeout(() => {
        resolve(CheckStatuses.FAILED);
      }, this.#timeoutMs);
    });
    try {
      const answered = this.#probe.pingRedis().then((): CheckStatus => CheckStatuses.OK);
      return await Promise.race([answered, timedOut]);
    } catch {
      return CheckStatuses.FAILED;
    } finally {
      clearTimeout(timer);
    }
  }

  #checkSubscription(): CheckStatus {
    try {
      return this.#probe.isSubscribed() ? CheckStatuses.OK : CheckStatuses.FAILED;
    } catch {
      return CheckStatuses.FAILED;
    }
  }
}
