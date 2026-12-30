import type { IReadinessProbe } from "../../../src/application/ports/services/readiness-probe.port.ts";

export type FakeRedisMode = "ok" | "failing" | "hanging" | "throwing";

export class FakeReadinessProbe implements IReadinessProbe {
  redis: FakeRedisMode = "ok";
  subscribed = true;
  subscriptionThrows = false;

  pingRedis(): Promise<void> {
    switch (this.redis) {
      case "ok":
        return Promise.resolve();
      case "failing":
        return Promise.reject(new Error("connect failed: password=hunter2 host=10.0.0.5"));
      case "hanging":
        return new Promise<void>(() => undefined);
      case "throwing":
        throw new Error("probe crashed: password=hunter2 host=10.0.0.5");
    }
  }

  isSubscribed(): boolean {
    if (this.subscriptionThrows) {
      throw new Error("subscriber crashed: password=hunter2 host=10.0.0.5");
    }
    return this.subscribed;
  }
}
