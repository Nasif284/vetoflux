import { randomUUID } from "node:crypto";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import type { ResolveHost } from "@vetoflux/mcp-transport";
import { ToolStatus, type Tool, type Upstream } from "@vetoflux/proto";
import {
  createTestCertificate,
  FakeMcpServer,
  type IFakeMcpServerOptions,
} from "@vetoflux/testkit/mcp";
import type { Redis } from "ioredis";
import type { IPolicyBundle } from "../../src/domain/entities/workspace-config.entity.ts";
import { Sha256ToolFingerprinter } from "../../src/infrastructure/services/crypto/sha256-tool-fingerprinter.ts";
import { aToolMessage } from "../builders/bundle-message.builder.ts";
import { aPolicyBundle } from "../builders/workspace-config.builder.ts";
import {
  aTenant,
  publish,
  sealCredential,
  type IMcpAnswer,
  type ITenant,
  type ITenantOptions,
  type ITestGateway,
} from "./gateway-fixture.ts";

export const UPSTREAM_TOKEN = "made-up-upstream-token-0001";
export const ECHO = {
  name: "echo",
  description: "Says it back",
  inputSchema: { type: "object" },
};

const certificate = createTestCertificate(["mcp.test"]);
const originalCertificates = getCACertificates("default");
const servers: FakeMcpServer[] = [];

/** The gateway has no CA option, so a test trusts its certificate process-wide. */
export function trustFakeUpstreams(): void {
  setDefaultCACertificates([...originalCertificates, certificate.cert]);
}

export async function stopFakeUpstreams(): Promise<void> {
  setDefaultCACertificates(originalCertificates);
  await Promise.all(servers.map((server) => server.close()));
}

export const resolveToLoopback: ResolveHost = (_hostname, _options, callback) => {
  process.nextTick(callback, null, [{ address: "127.0.0.1", family: 4 }]);
};

export async function startUpstream(
  options: Partial<IFakeMcpServerOptions> = {},
): Promise<FakeMcpServer> {
  const server = await FakeMcpServer.start({
    ...certificate,
    transport: "streamable_http",
    pages: [[ECHO]],
    ...options,
  });
  servers.push(server);
  return server;
}

/** A tool approved with the hashes of this definition. */
export function approvedTool(definition: { name: string }, overrides: Partial<Tool> = {}): Tool {
  const hashes = new Sha256ToolFingerprinter().fingerprint(definition)?.hashes;
  if (hashes === undefined || hashes === null) {
    throw new Error("the test's tool cannot be hashed");
  }
  return aToolMessage({
    id: randomUUID(),
    name: definition.name,
    status: ToolStatus.TOOL_STATUS_ACTIVE,
    approvedDescriptionHash: Buffer.from(hashes.descriptionHash),
    approvedSchemaHash: Buffer.from(hashes.schemaHash),
    ...overrides,
  });
}

export function baseUrlOf(server: FakeMcpServer): string {
  return `https://mcp.test:${String(server.port)}/mcp`;
}

/** A published workspace whose agent may use the fake upstream, with a published policy. */
export async function publishTenant(
  redis: Redis,
  server: FakeMcpServer,
  options: ITenantOptions & {
    readonly withoutPolicyBytes?: boolean;
    readonly policy?: IPolicyBundle;
  } = {},
): Promise<ITenant> {
  const policy = options.withoutPolicyBytes === true ? null : (options.policy ?? aPolicyBundle());
  const tenant = aTenant({
    ...options,
    header: {
      policyVersionId: "policy-1",
      policyBundleHash: Buffer.from(policy?.hash ?? []),
      ...options.header,
    },
    upstream: { baseUrl: baseUrlOf(server), tools: [approvedTool(ECHO)], ...options.upstream },
  });
  const credential =
    options.upstream?.credential ?? (await sealCredential(tenant, { secret: UPSTREAM_TOKEN }));
  const bundle = { ...tenant.bundle, policyBundle: Buffer.from(policy?.bytes ?? []) };
  const sealed = withUpstream({ ...tenant, bundle }, { credential });
  await publish(redis, sealed);
  return sealed;
}

export function withUpstream(tenant: ITenant, changes: Partial<Upstream>): ITenant {
  const upstreams = tenant.bundle.upstreams.map((upstream) => ({ ...upstream, ...changes }));
  return { ...tenant, bundle: { ...tenant.bundle, upstreams } };
}

export const rpc = (
  method: string,
  params: Record<string, unknown> = {},
  id: string | number = 1,
) => ({ jsonrpc: "2.0", id, method, params }) as const;

export const INITIALIZE = rpc("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "test-agent", version: "1" },
});

export const CALL = rpc("tools/call", {
  name: "echo",
  arguments: { text: "hello" },
  _meta: { progressToken: "p-1" },
});

/** Opens a session and returns the headers every later request needs. */
export async function openSession(
  gateway: ITestGateway,
  tenant: ITenant,
): Promise<Record<string, string>> {
  const { status, text, headers } = await gateway.send(tenant, INITIALIZE);
  const token = headers.get("mcp-session-id");
  if (status !== 200 || token === null) {
    throw new Error(`no session: ${String(status)} ${text}`);
  }
  return { "mcp-session-id": token };
}

export type RpcMessage = Readonly<Record<string, unknown>>;

/** The JSON-RPC messages of an answer, whether it came as JSON or as an event stream. */
export function messagesOf({ headers, text }: IMcpAnswer): RpcMessage[] {
  if (headers.get("content-type") !== "text/event-stream") {
    return [JSON.parse(text) as RpcMessage];
  }
  return text
    .split("\n\n")
    .filter((event) => event !== "")
    .map((event) => JSON.parse(event.slice(event.indexOf("data: ") + 6)) as RpcMessage);
}

export function methodsSeenBy(server: FakeMcpServer): unknown[] {
  return server.requests.map(({ body }) => (body as { method?: string } | null)?.method);
}
