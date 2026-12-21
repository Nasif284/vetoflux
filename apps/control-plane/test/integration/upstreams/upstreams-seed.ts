import { AuthTypes } from "../../../src/modules/upstreams/domain/enums/auth-type.enum.ts";
import { Upstream } from "../../../src/modules/upstreams/domain/entities/upstream.entity.ts";
import { UpstreamKinds } from "../../../src/modules/upstreams/domain/enums/upstream-kind.enum.ts";
import { UpstreamTransports } from "../../../src/modules/upstreams/domain/enums/upstream-transport.enum.ts";
import { UpstreamBaseUrl } from "../../../src/modules/upstreams/domain/value-objects/upstream-base-url.value-object.ts";
import { UpstreamId } from "../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import { UpstreamName } from "../../../src/modules/upstreams/domain/value-objects/upstream-name.value-object.ts";
import { UpstreamCredential } from "../../../src/modules/upstreams/domain/value-objects/upstream-credential.value-object.ts";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { UserId } from "../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../src/shared/domain/value-objects/workspace-id.value-object.ts";

export const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
export const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
export const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
export const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";

export function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

export function rowId(n: number): string {
  return `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
}

export async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

export async function seedUsersAndWorkspaces(admin: PrismaClient): Promise<void> {
  await admin.$executeRaw`
    TRUNCATE users, workspaces, outbox_events CASCADE`;
  await admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
    VALUES (${USER_A}::uuid, 'alice@example.com'::citext, 'Alice', 'stamp', now(), now()),
           (${USER_B}::uuid, 'bob@example.com'::citext, 'Bob', 'stamp', now(), now())`;
  await admin.$executeRaw`
    INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
    VALUES (${WORKSPACE_A}::uuid, 'workspace-a', 'Workspace A', 'active', ${USER_A}::uuid, now()),
           (${WORKSPACE_B}::uuid, 'workspace-b', 'Workspace B', 'active', ${USER_B}::uuid, now())`;
}

export interface UpstreamOverrides {
  id?: string;
  workspaceId?: string;
  name?: string;
  createdBy?: string;
  now?: Date;
  authType?: "none" | "bearer";
}

/** A valid remote MCP upstream; `bearer` comes with the credential the entity requires. */
export function buildUpstream(overrides: UpstreamOverrides = {}): Upstream {
  const authType = overrides.authType ?? AuthTypes.NONE;
  return Upstream.create({
    id: UpstreamId.create(overrides.id ?? rowId(100)),
    workspaceId: WorkspaceId.create(overrides.workspaceId ?? WORKSPACE_A),
    name: UpstreamName.create(overrides.name ?? "github-mcp"),
    kind: UpstreamKinds.MCP_REMOTE,
    provider: null,
    baseUrl: UpstreamBaseUrl.create("https://mcp.example.com/v1"),
    transport: UpstreamTransports.STREAMABLE_HTTP,
    authType,
    authHeaderName: null,
    credential:
      authType === AuthTypes.BEARER ? UpstreamCredential.bearer("sk-live-super-secret-1234") : null,
    createdBy: UserId.create(overrides.createdBy ?? USER_A),
    now: overrides.now ?? new Date("2026-12-21T09:00:00Z"),
  });
}

export function seedAdminUpstream(
  admin: PrismaClient,
  id: string,
  workspaceId: string,
  name: string,
  options: { kind?: string; archived?: boolean; createdAt?: string } = {},
): Promise<number> {
  const kind = options.kind ?? "mcp_remote";
  const remote = kind === "mcp_remote";
  const createdAt = options.createdAt ?? "2026-12-21T09:00:00Z";
  return admin.$executeRaw`
    INSERT INTO upstreams (id, workspace_id, name, kind, base_url, transport, auth_type, status,
                           created_by, updated_by, created_at, updated_at, archived_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${name}, ${kind},
            ${remote ? "https://mcp.example.com/v1" : null},
            ${remote ? "streamable_http" : "stdio"}, 'none', 'active',
            ${USER_A}::uuid, ${USER_A}::uuid, ${createdAt}::timestamptz, ${createdAt}::timestamptz,
            ${options.archived === true ? createdAt : null}::timestamptz)`;
}

export function seedAdminCredential(
  admin: PrismaClient,
  options: {
    id: string;
    workspaceId: string;
    upstreamId: string;
    version: number;
    isCurrent: boolean;
    hint?: string;
  },
): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO upstream_credentials (id, workspace_id, upstream_id, credential_version, ciphertext,
                                      nonce, wrapped_dek, kek_id, is_current, credential_hint,
                                      created_by)
    VALUES (${options.id}::uuid, ${options.workspaceId}::uuid, ${options.upstreamId}::uuid,
            ${options.version}, ${Buffer.alloc(32, 7)}::bytea, ${Buffer.alloc(12, 8)}::bytea,
            ${Buffer.alloc(60, 9)}::bytea, 'local-test-1', ${options.isCurrent},
            ${options.hint ?? "1234"}, ${USER_A}::uuid)`;
}
