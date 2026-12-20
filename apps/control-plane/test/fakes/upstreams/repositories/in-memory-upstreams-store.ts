import type { Upstream } from "../../../../src/modules/upstreams/domain/entities/upstream.entity.ts";
import type { ConfigChange } from "../../../../src/modules/upstreams/application/ports/repositories/config-change-outbox.repository.port.ts";
import type { NewCredentialVersion } from "../../../../src/modules/upstreams/application/ports/repositories/upstream-credential.repository.port.ts";

export interface UpstreamsStoreSnapshot {
  upstreams: Map<string, Upstream>;
  credentials: NewCredentialVersion[];
  configChanges: ConfigChange[];
}

export class InMemoryUpstreamsStore {
  upstreams = new Map<string, Upstream>();
  credentials: NewCredentialVersion[] = [];
  configChanges: ConfigChange[] = [];

  snapshot(): UpstreamsStoreSnapshot {
    return {
      upstreams: new Map(this.upstreams),
      credentials: [...this.credentials],
      configChanges: [...this.configChanges],
    };
  }

  restore(snapshot: UpstreamsStoreSnapshot): void {
    this.upstreams = new Map(snapshot.upstreams);
    this.credentials = [...snapshot.credentials];
    this.configChanges = [...snapshot.configChanges];
  }

  isEmpty(): boolean {
    return (
      this.upstreams.size === 0 && this.credentials.length === 0 && this.configChanges.length === 0
    );
  }
}
