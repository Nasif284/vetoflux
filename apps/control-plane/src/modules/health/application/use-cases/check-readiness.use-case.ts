import type { DependencyProbe } from "../ports/services/dependency-probe.port.ts";
import type {
  CheckReadiness,
  ReadinessResult,
} from "../ports/use-cases/check-readiness.use-case.port.ts";
import { CheckStatuses, type CheckStatus } from "../../domain/enums/check-status.enum.ts";

export class CheckReadinessUseCase implements CheckReadiness {
  readonly #probes: readonly DependencyProbe[];
  readonly #timeoutMs: number;

  constructor(deps: { probes: readonly DependencyProbe[]; timeoutMs: number }) {
    // A bad wiring fails at startup, not on the first readiness request.
    if (!Number.isInteger(deps.timeoutMs) || deps.timeoutMs <= 0) {
      throw new Error("CheckReadiness: timeoutMs must be a positive integer");
    }
    const names = deps.probes.map((probe) => probe.name);
    if (names.some((name) => name === "")) {
      throw new Error("CheckReadiness: a probe name is empty");
    }
    if (new Set(names).size !== names.length) {
      throw new Error("CheckReadiness: two probes share a name");
    }
    this.#probes = deps.probes;
    this.#timeoutMs = deps.timeoutMs;
  }

  async execute(): Promise<ReadinessResult> {
    const statuses = await Promise.all(this.#probes.map((probe) => this.#run(probe)));
    const checks: Record<string, CheckStatus> = {};
    this.#probes.forEach((probe, index) => {
      checks[probe.name] = statuses[index] ?? CheckStatuses.FAILED;
    });
    return { ready: statuses.every((status) => status === CheckStatuses.OK), checks };
  }

  // Never rejects: a failure, a synchronous throw or a timeout all count as "failed".
  async #run(probe: DependencyProbe): Promise<CheckStatus> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<CheckStatus>((resolve) => {
      timer = setTimeout(() => {
        resolve(CheckStatuses.FAILED);
      }, this.#timeoutMs);
    });
    try {
      // Inside the try, so a probe that throws synchronously is caught like one that rejects.
      const checked = probe.check().then((): CheckStatus => CheckStatuses.OK);
      return await Promise.race([checked, timedOut]);
    } catch {
      return CheckStatuses.FAILED;
    } finally {
      clearTimeout(timer);
    }
  }
}
