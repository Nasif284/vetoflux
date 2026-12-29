import type { ChainableCommander, Redis } from "ioredis";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type {
  IConfigStore,
  IPointerTarget,
  IStoredPointer,
} from "../../../application/ports/services/config-store.port.ts";
import { ConfigPublishErrors } from "../../../domain/errors/config-publish.errors.ts";
import type { IKeyIndexEntry } from "../../../domain/services/bundle-content-rules.ts";
import { BundleHash } from "../../../domain/value-objects/bundle-hash.value-object.ts";
import { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";
import {
  BUNDLE_MISSING,
  MOVE_CONFIG_POINTER,
  POINTER_NOT_MOVED,
  POINTER_UNREADABLE,
} from "./move-config-pointer.lua.ts";

const CHANGED_CHANNEL = "cfg:v1:changed";
const STARTUP_CHECK_KEY = "cfg:v1:startup-check";
/** For a bundle no pointer names: a new one before the move, or the one just replaced. */
const UNREFERENCED_BUNDLE_TTL_SECONDS = 300;
const KEYS_PER_BATCH = 500;

export class RedisConfigStore implements IConfigStore {
  readonly #redis: Redis;
  #scriptSha: string | null = null;

  constructor(redis: Redis) {
    this.#redis = redis;
  }

  /** Loads the pointer script. Throws `storeAccessDenied` when the login lacks a right. */
  async prepare(): Promise<void> {
    await answered(async () => {
      await this.#loadMoveScript();
      await this.#redis.hmget(STARTUP_CHECK_KEY, "config_version");
      await this.#redis.exists(STARTUP_CHECK_KEY);
      await this.#redis.persist(STARTUP_CHECK_KEY);
    });
  }

  async isReachable(): Promise<boolean> {
    try {
      await this.#redis.ping();
      return true;
    } catch {
      return false;
    }
  }

  async current(workspaceId: WorkspaceId): Promise<IStoredPointer | null> {
    const [version, hash, publicationId, needsRetry] = await answered(() =>
      this.#redis.hmget(
        pointerKey(workspaceId),
        "config_version",
        "bundle_hash",
        "publication_id",
        "needs_retry",
      ),
    );
    if (typeof version !== "string") {
      return null;
    }
    return readable(() => ({
      version: ConfigVersion.parse(version),
      hash: BundleHash.fromHex(hash ?? ""),
      publicationId: publicationId ?? null,
      needsRetry: needsRetry === "1",
    }));
  }

  async holds(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    keyHashes: readonly Uint8Array[],
  ): Promise<boolean> {
    const names = [bundleKey(workspaceId, version), ...keyHashes.map(keyIndexKey)];
    const replies = await this.#inBatches(names, (batch, name) => batch.exists(name));
    return replies.every((reply) => reply === 1);
  }

  async deleteKeyIndex(keyHashes: readonly Uint8Array[]): Promise<void> {
    await this.#inBatches(keyHashes, (batch, hash) => batch.del(keyIndexKey(hash)));
  }

  async writeBundle(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    bytes: Uint8Array,
  ): Promise<void> {
    const name = bundleKey(workspaceId, version);
    await answered(() =>
      this.#redis.set(name, Buffer.from(bytes), "EX", UNREFERENCED_BUNDLE_TTL_SECONDS),
    );
  }

  async setKeyIndex(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    entries: readonly IKeyIndexEntry[],
  ): Promise<void> {
    await this.#inBatches(entries, (batch, { keyHash, agentId }) =>
      batch.hset(keyIndexKey(keyHash), {
        workspace_id: workspaceId.value,
        agent_id: agentId,
        config_version: version.toString(),
      }),
    );
  }

  // One script, so a crash can leave neither a bundle without expiry nor a pointer to nothing.
  async movePointer(
    workspaceId: WorkspaceId,
    target: IPointerTarget,
  ): Promise<"moved" | "not_moved"> {
    const version = target.version.toString();
    const reply = await answered(() =>
      this.#runMoveScript(
        [pointerKey(workspaceId), bundleKey(workspaceId, target.version)],
        [
          bundlePrefix(workspaceId),
          version,
          String(UNREFERENCED_BUNDLE_TTL_SECONDS),
          target.hash.toHex(),
          String(target.publishedAt.getTime()),
          target.publicationId,
          target.needsRetry ? "1" : "0",
          CHANGED_CHANNEL,
          JSON.stringify({ workspace_id: workspaceId.value, config_version: version }),
        ],
      ),
    );
    return reply === POINTER_NOT_MOVED ? "not_moved" : "moved";
  }

  async deleteBundle(workspaceId: WorkspaceId, version: ConfigVersion): Promise<void> {
    await answered(() => this.#redis.del(bundleKey(workspaceId, version)));
  }

  async #runMoveScript(keys: string[], args: string[]): Promise<unknown> {
    const sha = this.#scriptSha ?? (await this.#loadMoveScript());
    try {
      return await this.#redis.evalsha(sha, keys.length, ...keys, ...args);
    } catch (error) {
      if (!messageOf(error).startsWith("NOSCRIPT")) {
        throw error;
      }
      return this.#redis.evalsha(await this.#loadMoveScript(), keys.length, ...keys, ...args);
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
  ): Promise<unknown[]> {
    const results: unknown[] = [];
    for (let start = 0; start < items.length; start += KEYS_PER_BATCH) {
      await answered(async () => {
        const batch = this.#redis.pipeline();
        for (const item of items.slice(start, start + KEYS_PER_BATCH)) {
          add(batch, item);
        }
        for (const [error, reply] of (await batch.exec()) ?? []) {
          if (error !== null) {
            throw error;
          }
          results.push(reply);
        }
      });
    }
    return results;
  }
}

function pointerKey(workspaceId: WorkspaceId): string {
  return `cfg:v1:{${workspaceId.value}}:current`;
}

function bundlePrefix(workspaceId: WorkspaceId): string {
  return `cfg:v1:{${workspaceId.value}}:bundle:`;
}

function bundleKey(workspaceId: WorkspaceId, version: ConfigVersion): string {
  return `${bundlePrefix(workspaceId)}${version.toString()}`;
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
    if (message.startsWith(BUNDLE_MISSING)) {
      throw ConfigPublishErrors.bundleMissing();
    }
    if (/^NOPERM|ACL failure in script/.test(message)) {
      throw ConfigPublishErrors.storeAccessDenied();
    }
    // Security: only the message is kept, because ioredis errors carry the command's arguments.
    throw ConfigPublishErrors.storeUnavailable(new Error(message));
  }
}
