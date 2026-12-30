import { setTimeout as delay } from "node:timers/promises";
import { constantTimeEqual } from "@vetoflux/crypto";
import type { Logger } from "@vetoflux/logger";
import type { Redis } from "ioredis";
import { AuthorizeAgentUseCase } from "./application/use-cases/authorize-agent.use-case.ts";
import { CheckReadinessUseCase } from "./application/use-cases/check-readiness.use-case.ts";
import { GetWorkspaceConfigUseCase } from "./application/use-cases/get-workspace-config.use-case.ts";
import { RefreshWorkspaceConfigUseCase } from "./application/use-cases/refresh-workspace-config.use-case.ts";
import { AccessRules } from "./domain/services/access-rules.ts";
import {
  gatewayKeyBytes,
  type EdgeGatewayConfig,
} from "./infrastructure/config/edge-gateway-config.ts";
import { InMemoryLoadedConfigRepository } from "./infrastructure/repositories/in-memory-loaded-config.repository.ts";
import { RedisConfigRepository } from "./infrastructure/repositories/redis-config.repository.ts";
import { RedisKeyIndexRepository } from "./infrastructure/repositories/redis-key-index.repository.ts";
import { SystemClock } from "./infrastructure/services/clock/system-clock.ts";
import { HmacAgentKeyHasher } from "./infrastructure/services/crypto/hmac-agent-key-hasher.ts";
import { createRedisClient } from "./infrastructure/services/redis/redis-client.ts";
import { RedisReadinessProbe } from "./infrastructure/services/redis/redis-readiness-probe.ts";
import { createHttpServer } from "./interface/http/http-server.ts";
import { RequestDrain } from "./interface/http/request-drain.ts";
import { CheckConfigVersionsJob } from "./interface/jobs/check-config-versions.job.ts";
import { ConfigChangedSubscriber } from "./interface/redis/config-changed.subscriber.ts";

const REDIS_TIMEOUT_MS = 500;

export interface IEdgeGateway {
  /** Resolves once the gateway listens; Redis may still be unreachable, which `/readyz` shows. */
  start(): Promise<void>;
  /** Refuses new requests, waits for the open ones up to SHUTDOWN_GRACE_MS, then closes. */
  stop(): Promise<void>;
}

export function createEdgeGateway(config: EdgeGatewayConfig, logger: Logger): IEdgeGateway {
  const commands = createConnection(config, logger, "commands");
  // Redis allows no other commands on a connection that subscribes, so it needs its own.
  const subscriber = createConnection(config, logger, "subscriber");

  const clock = new SystemClock();
  const configs = new RedisConfigRepository(commands);
  const loaded = new InMemoryLoadedConfigRepository();
  const refresh = new RefreshWorkspaceConfigUseCase({ configs, loaded, clock });
  const authorizeAgent = new AuthorizeAgentUseCase({
    keyIndex: new RedisKeyIndexRepository(commands),
    configs,
    getConfig: new GetWorkspaceConfigUseCase({ refresh, loaded, clock }),
    keyHasher: new HmacAgentKeyHasher(gatewayKeyBytes(config, "AGENT_KEY_HASH_KEY")),
    rules: new AccessRules({ sameBytes: constantTimeEqual }),
    clock,
  });
  const checkReadiness = new CheckReadinessUseCase({
    probe: new RedisReadinessProbe({ commands, subscriber }),
    timeoutMs: REDIS_TIMEOUT_MS,
  });

  const configChanges = new ConfigChangedSubscriber({ connection: subscriber, refresh, logger });
  const versionCheck = new CheckConfigVersionsJob({
    loadedWorkspaces: () => loaded.workspaceIds(),
    refresh,
    logger,
  });
  const drain = new RequestDrain();
  const app = createHttpServer({ authorizeAgent, checkReadiness, drain, logger });

  return {
    async start(): Promise<void> {
      configChanges.start();
      versionCheck.start();
      connectInBackground(commands);
      connectInBackground(subscriber);
      await app.listen({ host: config.HOST, port: config.PORT });
    },
    async stop(): Promise<void> {
      drain.begin();
      await Promise.race([
        drain.whenIdle(),
        delay(config.SHUTDOWN_GRACE_MS, undefined, { ref: false }),
      ]);
      versionCheck.stop();
      configChanges.stop();
      await app.close();
      commands.disconnect();
      subscriber.disconnect();
    },
  };
}

function createConnection(config: EdgeGatewayConfig, logger: Logger, connection: string): Redis {
  const redis = createRedisClient({
    url: config.REDIS_URL,
    username: config.REDIS_USERNAME,
    password: config.REDIS_PASSWORD.reveal(),
    commandTimeoutMs: REDIS_TIMEOUT_MS,
  });
  redis.on("error", (error: Error) => {
    // Security: only the message, because ioredis errors carry the command's arguments.
    logger.error({ connection, reason: error.message }, "Redis connection failed");
  });
  return redis;
}

function connectInBackground(redis: Redis): void {
  redis.connect().catch(() => {
    // The error listener has logged it, and ioredis keeps trying to connect.
  });
}
