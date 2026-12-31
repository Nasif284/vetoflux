import { randomBytes, randomUUID } from "node:crypto";
import { request as httpRequest, type ClientRequest } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { hmacSha256, LocalKeyEncryptionKey, sealEnvelope, sha256 } from "@vetoflux/crypto";
import { createLogger } from "@vetoflux/logger";
import {
  encodeWorkspaceConfig,
  type Agent,
  type Header,
  type SealedCredential,
  type Upstream,
  type WorkspaceConfig,
} from "@vetoflux/proto";
import type { Redis } from "ioredis";
import { expect, vi } from "vitest";
import { loadEdgeGatewayConfig } from "../../src/infrastructure/config/edge-gateway-config.ts";
import { createEdgeGateway, type IGatewayEdges } from "../../src/main.wiring.ts";
import {
  aBundleMessage,
  aGrantMessage,
  aHeaderMessage,
  aKeyMessage,
  anAgentMessage,
  anUpstreamMessage,
} from "../builders/bundle-message.builder.ts";

const PEPPER = randomBytes(32);
const KMS_KEY = randomBytes(32);
const SESSION_KEY = randomBytes(32);
const KMS_KEY_ID = "local-gateway-test";
const CHANNEL = "cfg:v1:changed";
// The gateway answers an unknown method itself, so an authorized request needs no upstream.
const MCP_BODY = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "test/unknown" });

/** Every log line of every gateway this file started. */
export const logLines: string[] = [];
/** Every value that must never show up in a log line. */
export const secrets = new Set<string>([
  "Bearer",
  PEPPER.toString("base64"),
  PEPPER.toString("hex"),
  KMS_KEY.toString("base64"),
  SESSION_KEY.toString("base64"),
]);
const startedGateways: ITestGateway[] = [];

export type LogLine = Readonly<Record<string, unknown>>;

export interface IAnswer {
  readonly status: number;
  readonly requestId: string;
  readonly text: string;
  readonly code: string | undefined;
  /** The "request completed" line of this request. */
  readonly log: LogLine;
}

export interface IOpenRequest {
  /** Sends the body the gateway is still waiting for, and returns the status of its answer. */
  finish(): Promise<number>;
  abort(): void;
  logLine(): Promise<LogLine>;
}

export interface IMcpAnswer {
  readonly status: number;
  readonly headers: Headers;
  readonly text: string;
  readonly log: LogLine;
}

export interface ITestGateway {
  readonly url: string;
  /** Sends one MCP message as the tenant's agent. */
  send(tenant: ITenant, message: unknown, headers?: Record<string, string>): Promise<IMcpAnswer>;
  call(upstreamName: string, key?: string, headers?: Record<string, string>): Promise<IAnswer>;
  /** With `declaredBytes` it sends all but the last of them, and can only be aborted. */
  openRequest(upstreamName: string, key: string, declaredBytes?: number): Promise<IOpenRequest>;
  health(path: "/healthz" | "/readyz"): Promise<{ status: number; body: unknown }>;
  waitUntilReady(): Promise<void>;
  stop(): Promise<void>;
}

export function newAgentKey(prefix: "live" | "test" = "live"): string {
  const key = `vf_${prefix}_${randomBytes(32).toString("base64url")}`;
  const hash = Buffer.from(keyHashOf(key));
  secrets.add(key).add(hash.toString("hex")).add(hash.toString("base64"));
  return key;
}

export function keyHashOf(key: string): Uint8Array {
  return hmacSha256(PEPPER, key);
}

export interface ITenant {
  readonly workspaceId: string;
  readonly agentId: string;
  readonly upstreamId: string;
  readonly upstreamName: string;
  readonly key: string;
  readonly bundle: WorkspaceConfig;
}

export interface ITenantOptions {
  readonly workspaceId?: string;
  readonly prefix?: "live" | "test";
  readonly upstreamName?: string;
  readonly expiresAt?: Date;
  readonly keyMode?: ReturnType<typeof aKeyMessage>["mode"];
  readonly agent?: Partial<Agent>;
  readonly header?: Partial<Header>;
  readonly upstream?: Partial<Upstream>;
}

/** One workspace with one agent, one key and one granted upstream. */
export function aTenant(options: ITenantOptions = {}): ITenant {
  const workspaceId = options.workspaceId ?? randomUUID();
  const agentId = randomUUID();
  const upstreamId = randomUUID();
  const upstreamName = options.upstreamName ?? "github";
  const key = newAgentKey(options.prefix);
  const { expiresAt, keyMode } = options;
  const keyMessage = aKeyMessage({
    keyHash: Buffer.from(keyHashOf(key)),
    ...(keyMode === undefined ? {} : { mode: keyMode }),
    ...(expiresAt === undefined ? {} : { expiresAt: toTimestamp(expiresAt) }),
  });
  const bundle = aBundleMessage({
    header: aHeaderMessage({ workspaceId, ...options.header }),
    agents: [
      anAgentMessage({
        id: agentId,
        keys: [keyMessage],
        grants: [aGrantMessage({ upstreamId })],
        ...options.agent,
      }),
    ],
    upstreams: [anUpstreamMessage({ id: upstreamId, name: upstreamName, ...options.upstream })],
  });
  return { workspaceId, agentId, upstreamId, upstreamName, key, bundle };
}

/** Seals a credential as S4 does, for exactly this workspace, upstream and version. */
export async function sealCredential(
  target: { workspaceId: string; upstreamId: string },
  body: Readonly<Record<string, string>>,
  version = 1,
): Promise<SealedCredential> {
  Object.values(body).forEach((value) => secrets.add(value));
  const { ciphertext, nonce, wrappedDek, kekId } = await sealEnvelope(
    new LocalKeyEncryptionKey(KMS_KEY_ID, KMS_KEY),
    Buffer.from(JSON.stringify(body)),
    `vetoflux:upstream-credential:v1|${target.workspaceId}|${target.upstreamId}|${String(version)}`,
  );
  return {
    ciphertext: Buffer.from(ciphertext),
    nonce: Buffer.from(nonce),
    wrappedDek: Buffer.from(wrappedDek),
    kekId,
  };
}

export interface IPublishOptions {
  readonly version?: bigint;
  /** The version written to the key index; an old one does not force a reload. */
  readonly indexVersion?: bigint;
  /** False loses the change message. */
  readonly announce?: boolean;
  readonly bundleHash?: string;
}

/** Writes what S4 writes, with the admin login. */
export async function publish(
  redis: Redis,
  tenant: ITenant,
  options: IPublishOptions = {},
): Promise<void> {
  const version = options.version ?? 1n;
  const { header } = tenant.bundle;
  const bytes = Buffer.from(
    encodeWorkspaceConfig({
      ...tenant.bundle,
      header: header === undefined ? undefined : { ...header, configVersion: version },
    }),
  );
  const prefix = `cfg:v1:{${tenant.workspaceId}}`;
  await redis.set(`${prefix}:bundle:${version.toString()}`, bytes);
  await indexKey(redis, tenant.key, tenant, options.indexVersion ?? version);
  await redis.hset(`${prefix}:current`, {
    config_version: version.toString(),
    bundle_hash: options.bundleHash ?? Buffer.from(sha256(bytes)).toString("hex"),
  });
  if (options.announce !== false) {
    await redis.publish(
      CHANNEL,
      JSON.stringify({ workspace_id: tenant.workspaceId, config_version: version.toString() }),
    );
  }
}

export async function indexKey(
  redis: Redis,
  key: string,
  target: { workspaceId: string; agentId: string },
  version = 1n,
): Promise<void> {
  await redis.hset(keyIndexName(key), {
    workspace_id: target.workspaceId,
    agent_id: target.agentId,
    config_version: version.toString(),
  });
}

export async function removeKeyFromIndex(redis: Redis, key: string): Promise<void> {
  await redis.del(keyIndexName(key));
}

export async function startGateway(options: {
  redisUrl: string;
  shutdownGraceMs?: number;
  edges?: Partial<IGatewayEdges>;
}): Promise<ITestGateway> {
  const redis = new URL(options.redisUrl);
  secrets.add(redis.password);
  const port = await freePort();
  const config = loadEdgeGatewayConfig({
    HOST: "127.0.0.1",
    PORT: String(port),
    LOG_LEVEL: "debug",
    SHUTDOWN_GRACE_MS: String(options.shutdownGraceMs ?? 1_000),
    REDIS_URL: `redis://${redis.host}`,
    REDIS_USERNAME: redis.username,
    REDIS_PASSWORD: redis.password,
    AGENT_KEY_HASH_KEY: PEPPER.toString("base64"),
    GATEWAY_LOCAL_KMS_KEY: KMS_KEY.toString("base64"),
    GATEWAY_LOCAL_KMS_KEY_ID: KMS_KEY_ID,
    MCP_SESSION_KEY: SESSION_KEY.toString("base64"),
  });
  const lines: string[] = [];
  const logger = createLogger({
    service: "edge-gateway",
    level: "debug",
    destination: {
      write: (line) => {
        lines.push(line);
        logLines.push(line);
      },
    },
  });
  const gateway = createEdgeGateway(config, logger, options.edges);
  await gateway.start();
  const url = `http://127.0.0.1:${String(port)}`;
  let stopping: Promise<void> | undefined;

  // The line is written after the answer is sent, so it can arrive a little later.
  const completedLine = (requestId: string): Promise<LogLine> =>
    vi.waitFor(() => {
      const found = lines
        .map((line) => JSON.parse(line) as LogLine)
        .find((line) => line["request_id"] === requestId && line["msg"] === "request completed");
      if (found === undefined) {
        throw new Error("no request log line yet");
      }
      return found;
    });

  const testGateway: ITestGateway = {
    url,
    async call(upstreamName, key, headers = {}) {
      const response = await fetch(`${url}/mcp/${upstreamName}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(key === undefined ? {} : { authorization: `Bearer ${key}` }),
          ...headers,
        },
        body: MCP_BODY,
        signal: AbortSignal.timeout(5_000),
      });
      const text = await response.text();
      const requestId = response.headers.get("x-request-id") ?? "";
      const body = JSON.parse(text) as { error?: { code?: string } };
      return {
        status: response.status,
        requestId,
        text,
        code: body.error?.code,
        log: await completedLine(requestId),
      };
    },
    async send({ upstreamName, key }, message, headers = {}) {
      const response = await fetch(`${url}/mcp/${upstreamName}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${key}`,
          ...headers,
        },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(10_000),
      });
      const text = await response.text();
      const log = await completedLine(response.headers.get("x-request-id") ?? "");
      return { status: response.status, headers: response.headers, text, log };
    },
    openRequest: (upstreamName, key, declaredBytes) =>
      openRequest(`${url}/mcp/${upstreamName}`, key, declaredBytes, completedLine),
    async health(path) {
      const response = await fetch(`${url}${path}`, { signal: AbortSignal.timeout(5_000) });
      return { status: response.status, body: await response.json() };
    },
    async waitUntilReady() {
      await vi.waitFor(
        async () => {
          expect((await testGateway.health("/readyz")).status).toBe(200);
        },
        { timeout: 10_000, interval: 100 },
      );
    },
    stop() {
      stopping ??= gateway.stop();
      return stopping;
    },
  };
  startedGateways.push(testGateway);
  return testGateway;
}

export async function stopGateways(): Promise<void> {
  await Promise.all(startedGateways.map((gateway) => gateway.stop()));
}

export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

// Resolves once the gateway has the headers: it answers "100 Continue" as it takes the request.
async function openRequest(
  url: string,
  key: string,
  declaredBytes: number | undefined,
  completedLine: (requestId: string) => Promise<LogLine>,
): Promise<IOpenRequest> {
  const client: ClientRequest = httpRequest(url, {
    method: "POST",
    agent: false,
    headers: {
      "content-type": "application/json",
      "content-length": declaredBytes ?? Buffer.byteLength(MCP_BODY),
      authorization: `Bearer ${key}`,
      expect: "100-continue",
    },
  });
  let requestId = "";
  const answered = new Promise<number>((resolve, reject) => {
    client.on("response", (response) => {
      requestId = String(response.headers["x-request-id"]);
      response.resume();
      response.on("end", () => {
        resolve(response.statusCode ?? 0);
      });
    });
    client.on("error", reject);
  });
  // A request the gateway cuts off must not surface as an unhandled rejection.
  answered.catch(() => undefined);
  await new Promise<void>((resolve, reject) => {
    client.on("continue", resolve);
    client.on("error", reject);
    client.flushHeaders();
  });
  if (declaredBytes !== undefined) {
    client.write(" ".repeat(declaredBytes - 1));
  }
  return {
    finish() {
      client.end(MCP_BODY);
      return answered;
    },
    abort() {
      client.destroy();
    },
    logLine: () => completedLine(requestId),
  };
}

function keyIndexName(key: string): string {
  return `cfg:v1:keyidx:${Buffer.from(keyHashOf(key)).toString("hex")}`;
}

function toTimestamp(date: Date): { seconds: bigint; nanos: number } {
  const ms = date.getTime();
  return { seconds: BigInt(Math.floor(ms / 1_000)), nanos: (ms % 1_000) * 1_000_000 };
}
