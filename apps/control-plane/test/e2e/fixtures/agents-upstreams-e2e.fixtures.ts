import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import {
  bearer,
  dataOf,
  type InjectResponse,
  type ITestUser,
  type IWorkspaceBody,
  type WorkspaceWorld,
} from "./workspace-e2e.fixtures.ts";

export type WriteMethod = "POST" | "PATCH" | "PUT" | "DELETE";
export type AnyMethod = "GET" | WriteMethod;

export interface IAgentBody {
  id: string;
  name: string;
  description: string;
  environment: string;
  status: string;
  dailyBudgetMicros: number | null;
  sessionBudgetMicros: number | null;
  maxIdenticalCalls: number;
  loopWindowSeconds: number;
  maxCallsPerMinute: number;
  maxCallsPerDay: number | null;
  archivedAt: string | null;
  version: number;
}

export interface IGrantBody {
  upstreamId: string;
  upstreamName: string;
  toolScope: string;
  allowedToolNames: string[];
  allowedModels: string[];
  maxOutputTokens: number | null;
}

export interface IAgentDetailBody extends IAgentBody {
  grants: IGrantBody[];
}

export interface IKeyBody {
  id: string;
  agentId: string;
  mode: string;
  keyPrefix: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
  state: string;
}

export interface ICreatedKeyBody extends IKeyBody {
  secret: string;
}

export interface IUpstreamBody {
  id: string;
  name: string;
  kind: string;
  provider: string | null;
  baseUrl: string | null;
  transport: string | null;
  authType: string;
  authHeaderName: string | null;
  status: string;
  credentialVersion: number | null;
  credentialHint: string | null;
  version: number;
}

export interface IUpstreamDetailBody extends IUpstreamBody {
  grantedAgents: { agentId: string; agentName: string }[];
}

export interface IUpstreamInput {
  name: string;
  kind: string;
  baseUrl: string;
  transport: string;
  authType: string;
  credential: { secret: string } | { username: string; password: string };
}

export function call(
  world: WorkspaceWorld,
  user: ITestUser | null,
  method: AnyMethod,
  url: string,
  payload?: object,
): Promise<InjectResponse> {
  if (method !== "PUT") {
    return world.request(user, method, url, payload === undefined ? {} : { payload });
  }
  return world.app.inject({
    method: "PUT",
    url: `/api/v1${url}`,
    headers: user === null ? {} : bearer(user),
    ...(payload === undefined ? {} : { payload }),
  });
}

export function newAgentName(): string {
  return `agent-${randomUUID().slice(0, 8)}`;
}

export function newUpstreamName(): string {
  return `up-${randomUUID().slice(0, 8)}`;
}

export function bearerUpstreamInput(overrides: Partial<IUpstreamInput> = {}): IUpstreamInput {
  return {
    name: newUpstreamName(),
    kind: "mcp_remote",
    baseUrl: `https://${randomUUID().slice(0, 8)}.example.com/mcp`,
    transport: "streamable_http",
    authType: "bearer",
    credential: { secret: `token-${randomUUID()}-Zq9X` },
    ...overrides,
  };
}

export async function createAgent(
  world: WorkspaceWorld,
  owner: ITestUser,
  workspace: IWorkspaceBody,
  overrides: object = {},
): Promise<IAgentBody> {
  const response = await call(world, owner, "POST", `/workspaces/${workspace.id}/agents`, {
    name: newAgentName(),
    environment: "development",
    ...overrides,
  });
  expect(response.statusCode).toBe(201);
  return dataOf<IAgentBody>(response);
}

export async function addUpstream(
  world: WorkspaceWorld,
  owner: ITestUser,
  workspace: IWorkspaceBody,
  input: IUpstreamInput = bearerUpstreamInput(),
): Promise<IUpstreamBody> {
  const response = await call(world, owner, "POST", `/workspaces/${workspace.id}/upstreams`, input);
  expect(response.statusCode).toBe(201);
  return dataOf<IUpstreamBody>(response);
}

export async function createKey(
  world: WorkspaceWorld,
  owner: ITestUser,
  workspace: IWorkspaceBody,
  agent: IAgentBody,
  payload: object = {},
): Promise<ICreatedKeyBody> {
  const response = await call(
    world,
    owner,
    "POST",
    `/workspaces/${workspace.id}/agents/${agent.id}/keys`,
    payload,
  );
  expect(response.statusCode).toBe(201);
  return dataOf<ICreatedKeyBody>(response);
}

export async function setGrant(
  world: WorkspaceWorld,
  owner: ITestUser,
  workspace: IWorkspaceBody,
  agent: IAgentBody,
  upstream: IUpstreamBody,
): Promise<IGrantBody> {
  const response = await call(
    world,
    owner,
    "PUT",
    `/workspaces/${workspace.id}/agents/${agent.id}/grants/${upstream.id}`,
    { toolScope: "all" },
  );
  expect(response.statusCode).toBe(200);
  return dataOf<IGrantBody>(response);
}

export function propertyNames(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(propertyNames);
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([name, inner]) => [name, ...propertyNames(inner)]);
  }
  return [];
}

export interface IRouteIds {
  workspaceId: string;
  agentId: string;
  keyId: string;
  upstreamId: string;
}

export interface IRouteCase {
  name: string;
  method: AnyMethod;
  url: string;
  payload?: object;
  usesId: "agent" | "key" | "upstream" | "none";
}

export function routeTable(ids: IRouteIds): IRouteCase[] {
  const ws = `/workspaces/${ids.workspaceId}`;
  const agent = `${ws}/agents/${ids.agentId}`;
  const upstream = `${ws}/upstreams/${ids.upstreamId}`;
  return [
    {
      name: "POST agents",
      method: "POST",
      url: `${ws}/agents`,
      payload: { name: newAgentName(), environment: "development" },
      usesId: "none",
    },
    { name: "GET agents", method: "GET", url: `${ws}/agents`, usesId: "none" },
    { name: "GET agent", method: "GET", url: agent, usesId: "agent" },
    {
      name: "PATCH agent",
      method: "PATCH",
      url: agent,
      payload: { version: 1, description: "changed" },
      usesId: "agent",
    },
    { name: "DELETE agent", method: "DELETE", url: agent, usesId: "agent" },
    { name: "POST keys", method: "POST", url: `${agent}/keys`, payload: {}, usesId: "agent" },
    { name: "GET keys", method: "GET", url: `${agent}/keys`, usesId: "agent" },
    {
      name: "POST revoke key",
      method: "POST",
      url: `${ws}/keys/${ids.keyId}/revoke`,
      payload: {},
      usesId: "key",
    },
    {
      name: "PUT grant",
      method: "PUT",
      url: `${agent}/grants/${ids.upstreamId}`,
      payload: { toolScope: "all" },
      usesId: "agent",
    },
    {
      name: "DELETE grant",
      method: "DELETE",
      url: `${agent}/grants/${ids.upstreamId}`,
      usesId: "agent",
    },
    {
      name: "POST upstreams",
      method: "POST",
      url: `${ws}/upstreams`,
      payload: bearerUpstreamInput(),
      usesId: "none",
    },
    { name: "GET upstreams", method: "GET", url: `${ws}/upstreams`, usesId: "none" },
    { name: "GET upstream", method: "GET", url: upstream, usesId: "upstream" },
    {
      name: "PATCH upstream",
      method: "PATCH",
      url: upstream,
      payload: { version: 1, status: "disabled" },
      usesId: "upstream",
    },
    { name: "DELETE upstream", method: "DELETE", url: upstream, usesId: "upstream" },
    {
      name: "POST upstream credentials",
      method: "POST",
      url: `${upstream}/credentials`,
      payload: { authType: "bearer", credential: { secret: `rotated-${randomUUID()}` } },
      usesId: "upstream",
    },
  ];
}
