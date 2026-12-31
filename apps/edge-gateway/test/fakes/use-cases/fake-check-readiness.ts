import type {
  ICheckReadiness,
  IReadinessResult,
} from "../../../src/application/ports/use-cases/check-readiness.use-case.port.ts";
import { CheckStatuses } from "../../../src/domain/enums/check-status.enum.ts";

export class FakeCheckReadiness implements ICheckReadiness {
  result: IReadinessResult = {
    ready: true,
    checks: { redis: CheckStatuses.OK, subscription: CheckStatuses.OK },
  };
  /** Thrown by every later call when set. */
  error: Error | null = null;
  calls = 0;
  #gate: Promise<void> = Promise.resolve();
  #onCall: (() => void)[] = [];

  async execute(): Promise<IReadinessResult> {
    this.calls += 1;
    this.#onCall.splice(0).forEach((resolve) => {
      resolve();
    });
    await this.#gate;
    if (this.error !== null) {
      throw this.error;
    }
    return this.result;
  }

  /** Keeps later calls open until the returned function is called. */
  hold(): () => void {
    let release = (): void => undefined;
    this.#gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return release;
  }

  /** Resolves at the next call. */
  nextCall(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.#onCall.push(resolve);
    });
  }
}
