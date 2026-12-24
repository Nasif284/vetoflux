import type { ChainableCommander, Redis } from "ioredis";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type {
  ConfigStore,
  PointerMove,
  PointerTarget,
} from "../../../application/ports/services/config-store.port.ts";
import { ConfigPublishErrors } from "../../../domain/errors/config-publish.errors.ts";
import type { KeyIndexEntry } from "../../../domain/services/bundle-content-rules.ts";
import { BundleHash } from "../../../domain/value-objects/bundle-hash.value-object.ts";
import { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";
import {
  MOVE_CONFIG_POINTER,
  NO_PREVIOUS_VERSION,
  POINTER_NOT_MOVED,
  POINTER_UNREADABLE,
} from "./move-config-pointer.lua.ts";

const CHANGED_CHANNEL = "cfg:v1:changed";
const REPLACED_BUNDLE_TTL_SECONDS = 3600;
const KEYS_PER_BATCH = 500;

export class RedisConfigStore implements ConfigStore {
  readonly #redis: Redis;
  #scriptSha: string | null = null;

  constructor(redis: Redis) {
    this.#redis = redis;
  }

  async currentVersion(workspaceId: WorkspaceId): Promise<ConfigVersion | null> {
    const stored = await this.#pointerField(workspaceId, "config_version");
    return stored === null ? null : readable(() => ConfigVersion.parse(stored));
  }

  async currentHash(workspaceId: WorkspaceId): Promise<BundleHash | null> {
    const stored = await this.#pointerField(workspaceId, "bundle_hash");
    return stored === null ? null : readable(() => BundleHash.fromHex(stored));
  }

  async deleteKeyIndex(keyHashes: readonly Uint8Array[]): Promise<void> {
    await this.#inBatches(keyHashes, (batch, hash) => batch.del(keyIndexKey(hash)));
  }

  async writeBundle(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    bytes: Uint8Array,
  ): Promise<void> {
    await answered(() => this.#redis.set(bundleKey(workspaceId, version), Buffer.from(bytes)));
  }

  async setKeyIndex(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    entries: readonly KeyIndexEntry[],
  ): Promise<void> {
    await this.#inBatches(entries, (batch, { keyHash, agentId }) =>
      batch.hset(keyIndexKey(keyHash), {
        workspace_id: workspaceId.value,
        agent_id: agentId,
        config_version: version.toString(),
      }),
    );
  }

  async movePointer(workspaceId: WorkspaceId, target: PointerTarget): Promise<PointerMove> {
    const version = target.version.toString();
    const previous = await answered(() =>
      this.#runMoveScript(pointerKey(workspaceId), [
        version,
        target.hash.toHex(),
        String(target.publishedAt.getTime()),
        CHANGED_CHANNEL,
        JSON.stringify({ workspace_id: workspaceId.value, config_version: version }),
      ]),
    );
    if (previous === POINTER_NOT_MOVED) {
      return { outcome: "not_moved" };
    }
    return {
      outcome: "moved",
      previous: previous === NO_PREVIOUS_VERSION ? null : ConfigVersion.parse(String(previous)),
    };
  }

  async expireBundle(workspaceId: WorkspaceId, version: ConfigVersion): Promise<void> {
    await answered(() =>
      this.#redis.expire(bundleKey(workspaceId, version), REPLACED_BUNDLE_TTL_SECONDS),
    );
  }

  async deleteBundle(workspaceId: WorkspaceId, version: ConfigVersion): Promise<void> {
    await answered(() => this.#redis.del(bundleKey(workspaceId, version)));
  }

  #pointerField(workspaceId: WorkspaceId, field: string): Promise<string | null> {
    return answered(() => this.#redis.hget(pointerKey(workspaceId), field));
  }

  async #runMoveScript(key: string, args: string[]): Promise<unknown> {
    const sha = this.#scriptSha ?? (await this.#loadMoveScript());
    try {
      return await this.#redis.evalsha(sha, 1, key, ...args);
    } catch (error) {
      if (!messageOf(error).startsWith("NOSCRIPT")) {
        throw error;
      }
      return this.#redis.evalsha(await this.#loadMoveScript(), 1, key, ...args);
    }
  }

  async #loadMoveScript(): Promise<string> {
    const sha = String(await this.#redis.script("LOAD", MOVE_CONFIG_POINTER));
    this.#scriptSha = sha;
    return sha;
  }

  async #inBatches<Item>(
    items: readonly Item[],
    add: (batch: ChainableCommander, item: Item) => unknown,
  ): Promise<void> {
    for (let start = 0; start < items.length; start += KEYS_PER_BATCH) {
      await answered(async () => {
        const batch = this.#redis.pipeline();
        for (const item of items.slice(start, start + KEYS_PER_BATCH)) {
          add(batch, item);
        }
        const replies = (await batch.exec()) ?? [];
        const failure = replies.find(([error]) => error !== null)?.[0];
        if (failure) {
          throw failure;
        }
      });
    }
  }
}

function pointerKey(workspaceId: WorkspaceId): string {
  return `cfg:v1:{${workspaceId.value}}:current`;
}

function bundleKey(workspaceId: WorkspaceId, version: ConfigVersion): string {
  return `cfg:v1:{${workspaceId.value}}:bundle:${version.toString()}`;
}

function keyIndexKey(keyHash: Uint8Array): string {
  return `cfg:v1:keyidx:${Buffer.from(keyHash).toString("hex")}`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "";
}

function readable<Value>(parse: () => Value): Value {
  try {
    return parse();
  } catch {
    throw ConfigPublishErrors.storeStateInvalid();
  }
}

async function answered<Reply>(command: () => Promise<Reply>): Promise<Reply> {
  try {
    return await command();
  } catch (error) {
    const message = messageOf(error);
    if (message.startsWith(POINTER_UNREADABLE) || message.startsWith("WRONGTYPE")) {
      throw ConfigPublishErrors.storeStateInvalid();
    }
    // Security: only the message is kept, because ioredis errors carry the command's arguments.
    throw ConfigPublishErrors.storeUnavailable(new Error(message));
  }
}
