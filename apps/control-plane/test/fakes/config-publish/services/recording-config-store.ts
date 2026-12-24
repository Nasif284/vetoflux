import type {
  ConfigStore,
  PointerMove,
  PointerTarget,
} from "../../../../src/modules/config-publish/application/ports/services/config-store.port.ts";
import type { KeyIndexEntry } from "../../../../src/modules/config-publish/domain/services/bundle-content-rules.ts";
import { ConfigPublishErrors } from "../../../../src/modules/config-publish/domain/errors/config-publish.errors.ts";
import type { BundleHash } from "../../../../src/modules/config-publish/domain/value-objects/bundle-hash.value-object.ts";
import type { ConfigVersion } from "../../../../src/modules/config-publish/domain/value-objects/config-version.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";

export type StoreOperation = keyof ConfigStore;

type FailureMode = "refused" | "applied_without_answer";

export interface IndexedKey {
  workspaceId: string;
  agentId: string;
  version: bigint;
}

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

/** Keeps what a gateway would read, and the order of the calls that changed it. */
export class RecordingConfigStore implements ConfigStore {
  readonly writes: StoreOperation[] = [];
  readonly bundles = new Map<string, Uint8Array>();
  readonly expiring = new Set<string>();
  readonly keyIndex = new Map<string, IndexedKey>();
  readonly pointers = new Map<string, PointerTarget>();
  readonly unreadablePointers = new Set<string>();
  beforeCall: (operation: StoreOperation) => void = () => undefined;
  readonly #failures = new Map<StoreOperation, FailureMode>();

  fail(operation: StoreOperation, mode: FailureMode = "refused"): void {
    this.#failures.set(operation, mode);
  }

  recover(): void {
    this.#failures.clear();
  }

  bundleVersions(workspaceId: WorkspaceId): string[] {
    return [...this.bundles.keys()]
      .filter((name) => name.startsWith(`${workspaceId.value}:`))
      .map((name) => name.slice(workspaceId.value.length + 1));
  }

  currentVersion(workspaceId: WorkspaceId): Promise<ConfigVersion | null> {
    return this.#call("currentVersion", () => this.#pointer(workspaceId)?.version ?? null);
  }

  currentHash(workspaceId: WorkspaceId): Promise<BundleHash | null> {
    return this.#call("currentHash", () => this.#pointer(workspaceId)?.hash ?? null);
  }

  deleteKeyIndex(keyHashes: readonly Uint8Array[]): Promise<void> {
    return this.#write("deleteKeyIndex", () => {
      for (const hash of keyHashes) {
        this.keyIndex.delete(hex(hash));
      }
    });
  }

  writeBundle(workspaceId: WorkspaceId, version: ConfigVersion, bytes: Uint8Array): Promise<void> {
    return this.#write("writeBundle", () => {
      this.bundles.set(this.#name(workspaceId, version), bytes);
    });
  }

  setKeyIndex(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    entries: readonly KeyIndexEntry[],
  ): Promise<void> {
    return this.#write("setKeyIndex", () => {
      for (const { keyHash, agentId } of entries) {
        this.keyIndex.set(hex(keyHash), {
          workspaceId: workspaceId.value,
          agentId,
          version: version.value,
        });
      }
    });
  }

  movePointer(workspaceId: WorkspaceId, target: PointerTarget): Promise<PointerMove> {
    return this.#write("movePointer", (): PointerMove => {
      const previous = this.#pointer(workspaceId)?.version ?? null;
      if (previous !== null && !target.version.isHigherThan(previous)) {
        return { outcome: "not_moved" };
      }
      this.pointers.set(workspaceId.value, target);
      return { outcome: "moved", previous };
    });
  }

  expireBundle(workspaceId: WorkspaceId, version: ConfigVersion): Promise<void> {
    return this.#write("expireBundle", () => {
      this.expiring.add(this.#name(workspaceId, version));
    });
  }

  deleteBundle(workspaceId: WorkspaceId, version: ConfigVersion): Promise<void> {
    return this.#write("deleteBundle", () => {
      this.bundles.delete(this.#name(workspaceId, version));
    });
  }

  #write<T>(operation: StoreOperation, apply: () => T): Promise<T> {
    this.writes.push(operation);
    return this.#call(operation, apply);
  }

  #call<T>(operation: StoreOperation, apply: () => T): Promise<T> {
    this.beforeCall(operation);
    const failure = this.#failures.get(operation);
    if (failure === "refused") {
      return Promise.reject(ConfigPublishErrors.storeUnavailable(new Error("refused")));
    }
    try {
      const result = apply();
      return failure === undefined
        ? Promise.resolve(result)
        : Promise.reject(ConfigPublishErrors.storeUnavailable(new Error("timed out")));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error("unexpected failure"));
    }
  }

  #pointer(workspaceId: WorkspaceId): PointerTarget | undefined {
    if (this.unreadablePointers.has(workspaceId.value)) {
      throw ConfigPublishErrors.storeStateInvalid();
    }
    return this.pointers.get(workspaceId.value);
  }

  #name(workspaceId: WorkspaceId, version: ConfigVersion): string {
    return `${workspaceId.value}:${version.toString()}`;
  }
}
