import { setTimeout as delay } from "node:timers/promises";
import { constantTimeEqual, LocalKeyEncryptionKey } from "@vetoflux/crypto";
import type { Logger } from "@vetoflux/logger";
import {
  isPublicAddress,
  resolveWithDns,
  type AddressPolicy,
  type ResolveHost,
} from "@vetoflux/mcp-transport";
import type { Redis } from "ioredis";
import type { IVerdictClient } from "./application/ports/services/verdict-client.port.ts";
import { AuthorizeAgentUseCase } from "./application/use-cases/authorize-agent.use-case.ts";
import { CallToolUseCase } from "./application/use-cases/call-tool.use-case.ts";
import { CancelCallUseCase } from "./application/use-cases/cancel-call.use-case.ts";
import { CheckMcpSessionUseCase } from "./application/use-cases/check-mcp-session.use-case.ts";
import { CheckReadinessUseCase } from "./application/use-cases/check-readiness.use-case.ts";
import { GetWorkspaceConfigUseCase } from "./application/use-cases/get-workspace-config.use-case.ts";
import { ListToolsUseCase } from "./application/use-cases/list-tools.use-case.ts";
import { OpenMcpSessionUseCase } from "./application/use-cases/open-mcp-session.use-case.ts";
import { RefreshWorkspaceConfigUseCase } from "./application/use-cases/refresh-workspace-config.use-case.ts";
import { AccessRules } from "./domain/services/access-rules.ts";
import { ToolRules } from "./domain/services/tool-rules.ts";
import {
  gatewayKeyBytes,
  type EdgeGatewayConfig,
} from "./infrastructure/config/edge-gateway-config.ts";
import { InMemoryLoadedConfigRepository } from "./infrastructure/repositories/in-memory-loaded-config.repository.ts";
import { RedisConfigRepository } from "./infrastructure/repositories/redis-config.repository.ts";
import { RedisKeyIndexRepository } from "./infrastructure/repositories/redis-key-index.repository.ts";
import { SystemClock } from "./infrastructure/services/clock/system-clock.ts";
import { EnvelopeCredentialOpener } from "./infrastructure/services/crypto/envelope-credential-opener.ts";
import { HmacAgentKeyHasher } from "./infrastructure/services/crypto/hmac-agent-key-hasher.ts";
import { SealedListCursor } from "./infrastructure/services/crypto/sealed-list-cursor.ts";
import { SealedSessionToken } from "./infrastructure/services/crypto/sealed-session-token.ts";
import { Sha256ToolFingerprinter } from "./infrastructure/services/crypto/sha256-tool-fingerprinter.ts";
import { LogToolChangeReporter } from "./infrastructure/services/logging/log-tool-change-reporter.ts";
import {
  HttpUpstreamMcp,
  type IUpstreamMcpLimits,
} from "./infrastructure/services/mcp/http-upstream-mcp.ts";
import { InMemoryCheckedTools } from "./infrastructure/services/memory/in-memory-checked-tools.ts";
import { InProcessAnswerBytes } from "./infrastructure/services/memory/in-process-answer-bytes.ts";
import { InProcessRequestLimits } from "./infrastructure/services/memory/in-process-request-limits.ts";
import { InProcessUpstreamSlots } from "./infrastructure/services/memory/in-process-upstream-slots.ts";
import { createRedisClient } from "./infrastructure/services/redis/redis-client.ts";
import { RedisReadinessProbe } from "./infrastructure/services/redis/redis-readiness-probe.ts";
import { UnavailableVerdictClient } from "./infrastructure/services/verdict/unavailable-verdict-client.ts";
import { createHttpServer } from "./interface/http/http-server.ts";
import { RequestDrain } from "./interface/http/request-drain.ts";
import { CheckConfigVersionsJob } from "./interface/jobs/check-config-versions.job.ts";
import { ConfigChangedSubscriber } from "./interface/redis/config-changed.subscriber.ts";

const REDIS_TIMEOUT_MS = 500;
const VERDICT_TIMEOUT_MS = 50;
const UPSTREAM_SLOTS = { perAgent: 20, perWorkspace: 100, total: 500 };
// Security: its own slots, so an agent with hanging calls can still stop one.
const CANCEL_SLOTS = { perAgent: 5, perWorkspace: 25, total: 100 };
const MAX_CHECKED_TOOLS = 20_000;
const REPORTED_CHANGES = { maxUpstreams: 1_000, maxToolsPerUpstream: 100 };
const MIB = 1024 * 1024;
const REQUEST_LIMITS = {
  openRequests: { perAgent: 40, perWorkspace: 100, total: 2_000 },
  bodyBytes: { perAgent: 16 * MIB, perWorkspace: 64 * MIB, total: 256 * MIB },
};
const ANSWER_BYTES = { perAgent: 32 * MIB, perWorkspace: 64 * MIB, total: 256 * MIB };
const UPSTREAM_LIMITS: IUpstreamMcpLimits = {
  connectMs: 5_000,
  shortRequestMs: 15_000,
  callSilenceMs: 60_000,
  callMs: 120_000,
  maxMessageBytes: 4 * MIB,
  maxResponseBytes: 16 * MIB,
  maxServerRequests: 20,
};

/** What a test replaces to reach a fake upstream or script a verdict; config cannot change it. */
export interface IGatewayEdges {
  readonly verdictClient: IVerdictClient;
  readonly resolveHost: ResolveHost;
  readonly isAllowedAddress: AddressPolicy;
}

// Security: no call is allowed until a policy engine decides, and only public addresses are reached.
const PRODUCTION_EDGES: IGatewayEdges = {
  verdictClient: new UnavailableVerdictClient(),
  resolveHost: resolveWithDns,
  isAllowedAddress: isPublicAddress,
};

export interface IEdgeGateway {
  /** Resolves once the gateway listens; Redis may still be unreachable, which `/readyz` shows. */
  start(): Promise<void>;
  /** Refuses new requests, waits for the open ones up to SHUTDOWN_GRACE_MS, then closes. */
  stop(): Promise<void>;
}

export function createEdgeGateway(
  config: EdgeGatewayConfig,
  logger: Logger,
  edges: Partial<IGatewayEdges> = {},
): IEdgeGateway {
  const { verdictClient, resolveHost, isAllowedAddress } = { ...PRODUCTION_EDGES, ...edges };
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
  const sessionKey = gatewayKeyBytes(config, "MCP_SESSION_KEY");
  const sessionToken = new SealedSessionToken({ key: sessionKey, clock });
  const answerBytes = new InProcessAnswerBytes(ANSWER_BYTES);
  const upstreamDeps = {
    answerBytes,
    sessionToken,
    credentialOpener: new EnvelopeCredentialOpener(
      new LocalKeyEncryptionKey(
        config.GATEWAY_LOCAL_KMS_KEY_ID,
        gatewayKeyBytes(config, "GATEWAY_LOCAL_KMS_KEY"),
      ),
    ),
    slots: new InProcessUpstreamSlots(UPSTREAM_SLOTS),
    upstreamMcp: new HttpUpstreamMcp({ resolveHost, isAllowedAddress, limits: UPSTREAM_LIMITS }),
  };
  const toolDeps = {
    ...upstreamDeps,
    fingerprinter: new Sha256ToolFingerprinter(),
    checkedTools: new InMemoryCheckedTools({ maxTools: MAX_CHECKED_TOOLS }),
    changeReporter: new LogToolChangeReporter({ logger, ...REPORTED_CHANGES }),
    rules: new ToolRules({ sameBytes: constantTimeEqual }),
    clock,
  };
  const app = createHttpServer({
    authorizeAgent,
    checkReadiness,
    openMcpSession: new OpenMcpSessionUseCase(upstreamDeps),
    checkMcpSession: new CheckMcpSessionUseCase({ sessionToken }),
    listTools: new ListToolsUseCase({
      ...toolDeps,
      listCursor: new SealedListCursor({ key: sessionKey }),
    }),
    callTool: new CallToolUseCase({
      ...toolDeps,
      verdictClient,
      verdictTimeoutMs: VERDICT_TIMEOUT_MS,
    }),
    cancelCall: new CancelCallUseCase({
      ...upstreamDeps,
      slots: new InProcessUpstreamSlots(CANCEL_SLOTS),
    }),
    drain,
    requestLimits: new InProcessRequestLimits(REQUEST_LIMITS),
    answerBytes,
    logger,
  });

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
