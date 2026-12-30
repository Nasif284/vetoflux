import type { DomainError } from "@vetoflux/errors";
import type {
  IConfigPointer,
  IConfigRepository,
} from "../../../src/application/ports/repositories/config.repository.port.ts";
import type { WorkspaceConfig } from "../../../src/domain/entities/workspace-config.entity.ts";
import type { ConfigVersion } from "../../../src/domain/value-objects/config-version.value-object.ts";
import type { WorkspaceId } from "../../../src/domain/value-objects/workspace-id.value-object.ts";

export type ConfigRead = "findCurrent" | "findBundle";

export interface IHeldReads {
  /** Resolves when the first held call has arrived. */
  readonly reached: Promise<void>;
  release(): void;
}

interface IHold {
  readonly read: ConfigRead;
  readonly workspaceId: string | null;
  readonly arrive: () => void;
  readonly released: Promise<void>;
}

export class InMemoryConfigRepository implements IConfigRepository {
  readonly findCurrentCalls: string[] = [];
  readonly findBundleCalls: { workspaceId: string; version: bigint }[] = [];
  readonly #pointers = new Map<string, IConfigPointer>();
  readonly #bundles = new Map<string, WorkspaceConfig>();
  readonly #failures = new Map<ConfigRead, DomainError>();
  readonly #holds = new Set<IHold>();

  setCurrent(workspaceId: WorkspaceId, pointer: IConfigPointer): void {
    this.#pointers.set(workspaceId.value, pointer);
  }

  removeCurrent(workspaceId: WorkspaceId): void {
    this.#pointers.delete(workspaceId.value);
  }

  // The key is given apart from the config, so a test can store a bundle under the wrong one.
  setBundle(workspaceId: WorkspaceId, version: ConfigVersion, config: WorkspaceConfig): void {
    this.#bundles.set(bundleKey(workspaceId, version), config);
  }

  removeBundle(workspaceId: WorkspaceId, version: ConfigVersion): void {
    this.#bundles.delete(bundleKey(workspaceId, version));
  }

  fail(read: ConfigRead, error: DomainError): void {
    this.#failures.set(read, error);
  }

  recover(read: ConfigRead): void {
    this.#failures.delete(read);
  }

  /** Holds matching calls open until released; without a workspace it holds every one. */
  hold(read: ConfigRead, workspaceId?: WorkspaceId): IHeldReads {
    let arrive = (): void => {};
    let open = (): void => {};
    const reached = new Promise<void>((resolve) => (arrive = resolve));
    const released = new Promise<void>((resolve) => (open = resolve));
    const held: IHold = { read, workspaceId: workspaceId?.value ?? null, arrive, released };
    this.#holds.add(held);
    return {
      reached,
      release: () => {
        this.#holds.delete(held);
        open();
      },
    };
  }

  async findCurrent(workspaceId: WorkspaceId): Promise<IConfigPointer | null> {
    this.findCurrentCalls.push(workspaceId.value);
    const pointer = this.#pointers.get(workspaceId.value) ?? null;
    return this.#answer("findCurrent", workspaceId, pointer);
  }

  async findBundle(
    workspaceId: WorkspaceId,
    pointer: IConfigPointer,
  ): Promise<WorkspaceConfig | null> {
    this.findBundleCalls.push({ workspaceId: workspaceId.value, version: pointer.version.value });
    const bundle = this.#bundles.get(bundleKey(workspaceId, pointer.version)) ?? null;
    return this.#answer("findBundle", workspaceId, bundle);
  }

  // The answer is fixed when the call starts, as for a read already sent to the store.
  async #answer<Value>(read: ConfigRead, workspaceId: WorkspaceId, value: Value): Promise<Value> {
    const failure = this.#failures.get(read);
    for (const held of this.#holds) {
      if (held.read === read && (held.workspaceId ?? workspaceId.value) === workspaceId.value) {
        held.arrive();
        await held.released;
      }
    }
    if (failure) {
      throw failure;
    }
    return value;
  }
}

function bundleKey(workspaceId: WorkspaceId, version: ConfigVersion): string {
  return `${workspaceId.value}:${version.toString()}`;
}
