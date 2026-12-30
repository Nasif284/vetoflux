import { sha256 } from "@vetoflux/crypto";
import {
  decodeWorkspaceConfig,
  type WorkspaceConfig as WorkspaceConfigMessage,
} from "@vetoflux/proto";
import type { Redis } from "ioredis";
import type {
  IConfigPointer,
  IConfigRepository,
} from "../../application/ports/repositories/config.repository.port.ts";
import type { WorkspaceConfig } from "../../domain/entities/workspace-config.entity.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import type { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
import { redisAnswer } from "../services/redis/redis-answer.ts";
import { toWorkspaceConfig } from "./mappers/workspace-config.mapper.ts";

const SHA256_HEX = /^[0-9a-f]{64}$/;

export class RedisConfigRepository implements IConfigRepository {
  readonly #redis: Redis;

  constructor(redis: Redis) {
    this.#redis = redis;
  }

  async findCurrent(workspaceId: WorkspaceId): Promise<IConfigPointer | null> {
    const [version = null, bundleHash = null] = await redisAnswer(() =>
      this.#redis.hmget(`cfg:v1:{${workspaceId.value}}:current`, "config_version", "bundle_hash"),
    );
    if (version === null && bundleHash === null) {
      return null;
    }
    if (version === null || bundleHash === null || !SHA256_HEX.test(bundleHash)) {
      throw EdgeGatewayErrors.configInvalid("the current pointer is incomplete or malformed");
    }
    return { version: ConfigVersion.parse(version), bundleHash };
  }

  async findBundle(
    workspaceId: WorkspaceId,
    { version, bundleHash }: IConfigPointer,
  ): Promise<WorkspaceConfig | null> {
    const bytes = await redisAnswer(() =>
      this.#redis.getBuffer(`cfg:v1:{${workspaceId.value}}:bundle:${version.toString()}`),
    );
    if (bytes === null) {
      return null;
    }
    // Security: checked before decoding, so damaged bytes never reach the parser.
    if (Buffer.from(sha256(bytes)).toString("hex") !== bundleHash) {
      throw EdgeGatewayErrors.configInvalid("the bundle does not match its SHA-256");
    }
    return toWorkspaceConfig(decoded(bytes));
  }
}

function decoded(bytes: Uint8Array): WorkspaceConfigMessage {
  try {
    return decodeWorkspaceConfig(bytes);
  } catch {
    throw EdgeGatewayErrors.configInvalid("the bundle cannot be decoded");
  }
}
