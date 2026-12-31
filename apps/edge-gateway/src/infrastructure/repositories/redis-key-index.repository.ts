import type { Redis } from "ioredis";
import type {
  IKeyIndexEntry,
  IKeyIndexRepository,
} from "../../application/ports/repositories/key-index.repository.port.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
import { redisAnswer } from "../services/redis/redis-answer.ts";

export class RedisKeyIndexRepository implements IKeyIndexRepository {
  readonly #redis: Redis;

  constructor(redis: Redis) {
    this.#redis = redis;
  }

  async find(keyHash: Uint8Array): Promise<IKeyIndexEntry | null> {
    const name = `cfg:v1:keyidx:${Buffer.from(keyHash).toString("hex")}`;
    const fields = await redisAnswer(() =>
      this.#redis.hmget(name, "workspace_id", "agent_id", "config_version"),
    );
    if (fields.every((value) => value === null)) {
      return null;
    }
    const [workspaceId, agentId, version] = fields;
    if (!workspaceId || !agentId || !version) {
      throw EdgeGatewayErrors.configInvalid("a key index entry is incomplete");
    }
    return {
      workspaceId: WorkspaceId.create(workspaceId),
      agentId,
      configVersion: ConfigVersion.parse(version),
    };
  }
}
