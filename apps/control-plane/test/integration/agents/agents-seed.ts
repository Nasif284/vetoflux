import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { Agent } from "../../../src/modules/agents/domain/entities/agent.entity.ts";
import { AgentEnvironments } from "../../../src/modules/agents/domain/enums/agent-environment.enum.ts";
import { AgentDescription } from "../../../src/modules/agents/domain/value-objects/agent-description.value-object.ts";
import { AgentId } from "../../../src/modules/agents/domain/value-objects/agent-id.value-object.ts";
import { AgentLimits } from "../../../src/modules/agents/domain/value-objects/agent-limits.value-object.ts";
import { AgentName } from "../../../src/modules/agents/domain/value-objects/agent-name.value-object.ts";
import { UserId } from "../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { USER_A, WORKSPACE_A } from "../upstreams/upstreams-seed.ts";

export interface AgentOverrides {
  id?: string;
  workspaceId?: string;
  name?: string;
  description?: string;
  createdBy?: string;
  now?: Date;
}

/** A valid active production agent with default limits. */
export function buildAgent(overrides: AgentOverrides = {}): Agent {
  return Agent.create({
    id: AgentId.create(overrides.id ?? "0190a1b2-0000-7000-8000-000000000201"),
    workspaceId: WorkspaceId.create(overrides.workspaceId ?? WORKSPACE_A),
    name: AgentName.create(overrides.name ?? "support-bot"),
    description: AgentDescription.create(overrides.description ?? ""),
    environment: AgentEnvironments.PRODUCTION,
    limits: AgentLimits.create(),
    createdBy: UserId.create(overrides.createdBy ?? USER_A),
    now: overrides.now ?? new Date("2026-12-21T09:00:00Z"),
  });
}

export function seedAdminAgent(
  admin: PrismaClient,
  id: string,
  workspaceId: string,
  name: string,
  options: { archived?: boolean; status?: string; createdAt?: string } = {},
): Promise<number> {
  const createdAt = options.createdAt ?? "2026-12-21T09:00:00Z";
  return admin.$executeRaw`
    INSERT INTO agents (id, workspace_id, name, environment, status, created_by, updated_by,
                        created_at, updated_at, archived_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${name}, 'production', ${options.status ?? "active"},
            ${USER_A}::uuid, ${USER_A}::uuid, ${createdAt}::timestamptz, ${createdAt}::timestamptz,
            ${options.archived === true ? createdAt : null}::timestamptz)`;
}

export interface SeedKeyOptions {
  id: string;
  workspaceId: string;
  agentId: string;
  /** Fills the 32-byte hash, so every key gets a distinct one. */
  hashByte: number;
  prefix?: string;
  createdAt?: string;
  expiresAt?: string | null;
  revokedAt?: string | null;
}

export function seedAdminKey(admin: PrismaClient, options: SeedKeyOptions): Promise<number> {
  const createdAt = options.createdAt ?? "2026-12-21T09:00:00Z";
  const revokedAt = options.revokedAt ?? null;
  return admin.$executeRaw`
    INSERT INTO agent_keys (id, workspace_id, agent_id, mode, key_prefix, key_hash, expires_at,
                            revoked_at, revoked_by, revoke_reason, created_by, created_at)
    VALUES (${options.id}::uuid, ${options.workspaceId}::uuid, ${options.agentId}::uuid, 'live',
            ${options.prefix ?? "vf_live_abcd"}, ${Buffer.alloc(32, options.hashByte)}::bytea,
            ${options.expiresAt ?? null}::timestamptz, ${revokedAt}::timestamptz,
            ${revokedAt === null ? null : USER_A}::uuid, ${revokedAt === null ? null : "other"},
            ${USER_A}::uuid, ${createdAt}::timestamptz)`;
}

export function seedAdminGrant(
  admin: PrismaClient,
  options: {
    id: string;
    workspaceId: string;
    agentId: string;
    upstreamId: string;
    createdAt?: string;
  },
): Promise<number> {
  const createdAt = options.createdAt ?? "2026-12-21T09:00:00Z";
  return admin.$executeRaw`
    INSERT INTO agent_grants (id, workspace_id, agent_id, upstream_id, tool_scope, created_by,
                              created_at, updated_at)
    VALUES (${options.id}::uuid, ${options.workspaceId}::uuid, ${options.agentId}::uuid,
            ${options.upstreamId}::uuid, 'all', ${USER_A}::uuid, ${createdAt}::timestamptz,
            ${createdAt}::timestamptz)`;
}
