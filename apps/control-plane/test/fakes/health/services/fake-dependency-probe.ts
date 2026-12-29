import type { IDependencyProbe } from "../../../../src/modules/health/application/ports/services/dependency-probe.port.ts";

export type FakeProbeMode = "ok" | "failing" | "hanging" | "throwing";

export class FakeDependencyProbe implements IDependencyProbe {
  readonly name: string;
  calls = 0;
  readonly #mode: FakeProbeMode;
  #release: () => void = () => undefined;

  constructor(name: string, mode: FakeProbeMode) {
    this.name = name;
    this.#mode = mode;
  }

  check(): Promise<void> {
    this.calls += 1;
    switch (this.#mode) {
      case "ok":
        return Promise.resolve();
      case "failing":
        return Promise.reject(new Error("connect failed: password=hunter2 host=10.0.0.5"));
      case "hanging":
        return new Promise<void>((resolve) => {
          this.#release = resolve;
        });
      case "throwing":
        throw new Error("probe crashed: password=hunter2 host=10.0.0.5");
    }
  }

  release(): void {
    this.#release();
  }
}
