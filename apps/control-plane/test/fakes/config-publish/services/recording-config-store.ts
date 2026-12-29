import type {
  IConfigStore,
  IPointerTarget,
  IStoredPointer,
} from "../../../../src/modules/config-publish/application/ports/services/config-store.port.ts";
import type { IKeyIndexEntry } from "../../../../src/modules/config-publish/domain/services/bundle-content-rules.ts";
import { ConfigPublishErrors } from "../../../../src/modules/config-publish/domain/errors/config-publish.errors.ts";
import type { ConfigVersion } from "../../../../src/modules/config-publish/domain/value-objects/config-version.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";

export type StoreOperation = keyof IConfigStore;

type FailureMode = "refused" | "applied_without_answer";

export interface IIndexedKey {
  workspaceId: string;
  agentId: string;
  version: bigint;
}

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

/** Keeps what a gateway would read, and the order of the calls that changed it. */
export class RecordingConfigStore implements IConfigStore {
  readonly writes: StoreOperation[] = [];
  readonly bundles = new Map<string, Uint8Array>();
  readonly keyIndex = new Map<string, IIndexedKey>();
  readonly pointers = new Map<string, IPointerTarget>();
  readonly unreadablePointers = new Set<string>();
  /** Answers `isReachable`, also while single calls fail. */
  reachable = true;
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

  isReachable(): Promise<boolean> {
    return Promise.resolve(this.reachable);
  }

  current(workspaceId: WorkspaceId): Promise<IStoredPointer | null> {
    return this.#call("current", () => this.#pointer(workspaceId) ?? null);
  }

  holds(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    keyHashes: readonly Uint8Array[],
  ): Promise<boolean> {
    return this.#call(
      "holds",
      () =>
        this.bundles.has(this.#name(workspaceId, version)) &&
        keyHashes.every((hash) => this.keyIndex.has(hex(hash))),
    );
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
    entries: readonly IKeyIndexEntry[],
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

  movePointer(workspaceId: WorkspaceId, target: IPointerTarget): Promise<"moved" | "not_moved"> {
    return this.#write("movePointer", (): "moved" | "not_moved" => {
      const previous = this.#pointer(workspaceId)?.version ?? null;
      if (previous !== null && !target.version.isHigherThan(previous)) {
        return "not_moved";
      }
      this.pointers.set(workspaceId.value, target);
      return "moved";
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

  #pointer(workspaceId: WorkspaceId): IPointerTarget | undefined {
    if (this.unreadablePointers.has(workspaceId.value)) {
      throw ConfigPublishErrors.storeStateInvalid();
    }
    return this.pointers.get(workspaceId.value);
  }

  #name(workspaceId: WorkspaceId, version: ConfigVersion): string {
    return `${workspaceId.value}:${version.toString()}`;
  }
}
