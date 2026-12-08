import type { RefreshToken } from "../../../../src/modules/identity/domain/entities/refresh-token.entity.ts";

export interface IdentityStoreSnapshot {
  refreshTokens: Map<string, RefreshToken>;
}

// One "database" shared by the in-memory repositories, so a test can see every write.
export class InMemoryIdentityStore {
  refreshTokens = new Map<string, RefreshToken>();

  // Copies the maps, not the entities: a rollback undoes inserts and deletes only. Fakes with a
  // `save` must store a fresh entity rather than mutate the stored one.
  snapshot(): IdentityStoreSnapshot {
    return { refreshTokens: new Map(this.refreshTokens) };
  }

  restore(snapshot: IdentityStoreSnapshot): void {
    this.refreshTokens = new Map(snapshot.refreshTokens);
  }
}
