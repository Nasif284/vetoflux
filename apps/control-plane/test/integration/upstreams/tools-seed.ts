import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { ToolFingerprint } from "../../../src/modules/upstreams/domain/entities/tool-fingerprint.entity.ts";
import { Tool } from "../../../src/modules/upstreams/domain/entities/tool.entity.ts";
import { LabelSources } from "../../../src/modules/upstreams/domain/enums/label-source.enum.ts";
import { ToolFingerprintStatuses } from "../../../src/modules/upstreams/domain/enums/tool-fingerprint-status.enum.ts";
import { ToolStatuses } from "../../../src/modules/upstreams/domain/enums/tool-status.enum.ts";
import { FingerprintHashes } from "../../../src/modules/upstreams/domain/value-objects/fingerprint-hashes.value-object.ts";
import { ToolDefinition } from "../../../src/modules/upstreams/domain/value-objects/tool-definition.value-object.ts";
import { ToolFingerprintId } from "../../../src/modules/upstreams/domain/value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../../../src/modules/upstreams/domain/value-objects/tool-id.value-object.ts";
import { ToolLabels } from "../../../src/modules/upstreams/domain/value-objects/tool-labels.value-object.ts";
import { UpstreamId } from "../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import type { TransactionClient } from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import { USER_A, WORKSPACE_A, rowId } from "./upstreams-seed.ts";

export const SEEDED_AT = new Date("2026-12-22T09:00:00Z");

export function toolId(n: number): string {
  return rowId(4000 + n);
}

export function fingerprintId(n: number): string {
  return rowId(5000 + n);
}

export function hashesOf(description: number, schema: number = description): FingerprintHashes {
  return FingerprintHashes.create({
    description: new Uint8Array(32).fill(description),
    schema: new Uint8Array(32).fill(schema),
  });
}

export function aDefinition(name: string, description = "Searches things."): ToolDefinition {
  return ToolDefinition.create({ name, description, inputSchema: { type: "object" } });
}

export interface IFingerprintOverrides {
  id: string;
  toolId: string;
  name?: string;
  description?: string;
  hashes?: FingerprintHashes;
  now?: Date;
}

export function buildFingerprint(options: IFingerprintOverrides): ToolFingerprint {
  return ToolFingerprint.record({
    id: ToolFingerprintId.create(options.id),
    toolId: ToolId.create(options.toolId),
    hashes: options.hashes ?? hashesOf(1),
    definition: aDefinition(options.name ?? "search", options.description),
    now: options.now ?? SEEDED_AT,
  });
}

export function buildTool(
  fingerprint: ToolFingerprint,
  upstreamId: string,
  now: Date = SEEDED_AT,
): Tool {
  return Tool.discover({
    id: fingerprint.toolId,
    upstreamId: UpstreamId.create(upstreamId),
    fingerprint,
    labels: ToolLabels.conservativeDefault(),
    now,
  });
}

// Plain SQL, so a test of one repository does not depend on the other one.
export function insertFingerprintRow(
  db: TransactionClient,
  fingerprint: ToolFingerprint,
  workspaceId: string = WORKSPACE_A,
): Promise<number> {
  const { hashes } = fingerprint;
  return db.$executeRaw`
    INSERT INTO tool_fingerprints (id, workspace_id, tool_id, description_hash, schema_hash,
                                   definition, status, created_at)
    VALUES (${fingerprint.id.value}::uuid, ${workspaceId}::uuid, ${fingerprint.toolId.value}::uuid,
            ${Buffer.from(hashes.description)}::bytea, ${Buffer.from(hashes.schema)}::bytea,
            ${JSON.stringify(fingerprint.definition.toJSON())}::jsonb,
            ${fingerprint.status}, ${fingerprint.createdAt}::timestamptz)`;
}

export interface ISeedFingerprint {
  id: string;
  workspaceId?: string;
  toolId: string;
  name?: string;
  description?: string;
  hashByte?: number;
  status?: string;
  createdAt?: string;
}

export function seedAdminFingerprint(
  db: TransactionClient,
  options: ISeedFingerprint,
): Promise<number> {
  const status = options.status ?? ToolFingerprintStatuses.PENDING_REVIEW;
  const reviewed = status !== ToolFingerprintStatuses.PENDING_REVIEW;
  const createdAt = options.createdAt ?? SEEDED_AT.toISOString();
  const hash = Buffer.alloc(32, options.hashByte ?? 1);
  const definition = aDefinition(options.name ?? "search", options.description).toJSON();
  return db.$executeRaw`
    INSERT INTO tool_fingerprints (id, workspace_id, tool_id, description_hash, schema_hash,
                                   definition, status, reviewed_by, reviewed_at, created_at)
    VALUES (${options.id}::uuid, ${options.workspaceId ?? WORKSPACE_A}::uuid,
            ${options.toolId}::uuid, ${hash}::bytea, ${hash}::bytea,
            ${JSON.stringify(definition)}::jsonb, ${status},
            ${reviewed ? USER_A : null}::uuid, ${reviewed ? createdAt : null}::timestamptz,
            ${createdAt}::timestamptz)`;
}

export interface ISeedTool {
  id: string;
  workspaceId?: string;
  upstreamId: string;
  fingerprintId: string;
  name?: string;
  description?: string;
  hashByte?: number;
  approved?: boolean;
  disabled?: boolean;
  archived?: boolean;
}

function statusOf(options: ISeedTool): string {
  if (options.disabled === true) {
    return ToolStatuses.DISABLED;
  }
  return options.approved === true ? ToolStatuses.ACTIVE : ToolStatuses.HELD;
}

/** A tool and its fingerprint in one transaction, so the deferred checks hold at commit. */
export async function seedAdminTool(admin: PrismaClient, options: ISeedTool): Promise<void> {
  const createdAt = SEEDED_AT.toISOString();
  const name = options.name ?? "search";
  const workspaceId = options.workspaceId ?? WORKSPACE_A;
  const approved = options.approved === true;
  await admin.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO tools (id, workspace_id, upstream_id, name, current_fingerprint_id,
                         approved_fingerprint_id, status, label_source, first_seen_at,
                         last_seen_at, created_at, updated_at, archived_at,
                         reads_private, reads_untrusted, sends_external, writes_data)
      VALUES (${options.id}::uuid, ${workspaceId}::uuid, ${options.upstreamId}::uuid, ${name},
              ${options.fingerprintId}::uuid, ${approved ? options.fingerprintId : null}::uuid,
              ${statusOf(options)}, ${LabelSources.SUGGESTED}, ${createdAt}::timestamptz,
              ${createdAt}::timestamptz, ${createdAt}::timestamptz, ${createdAt}::timestamptz,
              ${options.archived === true ? createdAt : null}::timestamptz,
              false, false, false, false)`;
    await seedAdminFingerprint(tx, {
      id: options.fingerprintId,
      workspaceId,
      toolId: options.id,
      name,
      ...(options.description === undefined ? {} : { description: options.description }),
      ...(options.hashByte === undefined ? {} : { hashByte: options.hashByte }),
      status: approved ? ToolFingerprintStatuses.APPROVED : ToolFingerprintStatuses.PENDING_REVIEW,
    });
  });
}

/** Fails unless another transaction holds a lock on the row. */
export async function expectRowLocked(
  admin: PrismaClient,
  table: "tools" | "tool_fingerprints",
  id: string,
): Promise<void> {
  const probe = admin.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('lock_timeout', '500ms', true)`;
    if (table === "tools") {
      await tx.$queryRaw`SELECT id::text FROM tools WHERE id = ${id}::uuid FOR UPDATE`;
    } else {
      await tx.$queryRaw`SELECT id::text FROM tool_fingerprints WHERE id = ${id}::uuid FOR UPDATE`;
    }
  });
  try {
    await probe;
  } catch (error: unknown) {
    if (/lock timeout|55P03/i.test(String(error))) {
      return;
    }
    throw error;
  }
  throw new Error(`expected the ${table} row to be locked`);
}
