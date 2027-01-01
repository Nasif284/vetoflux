import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import {
  PolicyStatuses,
  type PolicyStatus,
} from "../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import { PolicyRule } from "../../../src/modules/policies/domain/entities/policy-rule.entity.ts";
import type { IPolicyRuleInput } from "../../../src/modules/policies/application/ports/use-cases/update-draft.use-case.port.ts";
import { PolicyVersionId } from "../../../src/modules/policies/domain/value-objects/policy-version-id.value-object.ts";
import { UserId } from "../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import type { TransactionClient } from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import { aRuleInput } from "../../builders/policy-draft.builder.ts";
import {
  rowId,
  seedUsersAndWorkspaces,
  USER_A,
  USER_B,
  WORKSPACE_A,
  WORKSPACE_B,
} from "../upstreams/upstreams-seed.ts";

export const SCOPE_A = {
  workspaceId: WorkspaceId.create(WORKSPACE_A),
  userId: UserId.create(USER_A),
};
export const SCOPE_B = {
  workspaceId: WorkspaceId.create(WORKSPACE_B),
  userId: UserId.create(USER_B),
};
export const NOW = new Date("2026-12-31T09:00:00Z");
export const LATER = new Date("2026-12-31T10:00:00Z");
export const BUNDLE = new Uint8Array([1, 2, 3, 4]);

/** Deleting the workspaces empties the policy tables too. */
export async function seedPolicyTenants(admin: PrismaClient): Promise<void> {
  await seedUsersAndWorkspaces(admin);
}

export function versionId(n: number): PolicyVersionId {
  return PolicyVersionId.create(rowId(n));
}

export function aRule(n: number, overrides: Partial<IPolicyRuleInput> = {}): PolicyRule {
  return PolicyRule.create({
    ...aRuleInput({ ruleKey: `rule-${String(n)}`, ...overrides }),
    id: rowId(n),
  });
}

export async function storeBundle(
  db: PrismaClient | TransactionClient,
  id: PolicyVersionId,
  bundle: Uint8Array<ArrayBuffer> = BUNDLE,
): Promise<void> {
  await db.$executeRaw`
    UPDATE policy_versions
    SET compiled_bundle = ${bundle}::bytea, bundle_hash = sha256(${bundle}::bytea),
        validated_at = ${NOW}::timestamptz
    WHERE id = ${id.value}::uuid`;
}

/** Supersedes the published version and publishes this draft; the active pointer stays. */
export async function publishVersion(
  db: PrismaClient | TransactionClient,
  workspaceId: string,
  id: PolicyVersionId,
  bundle?: Uint8Array<ArrayBuffer>,
): Promise<void> {
  await db.$executeRaw`
    UPDATE policy_versions SET status = 'superseded'
    WHERE workspace_id = ${workspaceId}::uuid AND status = 'published'`;
  await storeBundle(db, id, bundle);
  await db.$executeRaw`
    UPDATE policy_versions
    SET status = 'published', change_note = 'seeded', published_by = ${USER_A}::uuid,
        published_at = ${NOW}::timestamptz
    WHERE id = ${id.value}::uuid`;
}

/** What publishing leaves in the database: the old version superseded, the new one active. */
export async function publishDraft(
  db: PrismaClient | TransactionClient,
  workspaceId: string,
  id: PolicyVersionId,
): Promise<void> {
  await publishVersion(db, workspaceId, id);
  await db.$executeRaw`
    UPDATE workspaces SET active_policy_version_id = ${id.value}::uuid
    WHERE id = ${workspaceId}::uuid`;
}

/** A version without rules in the given status; it never touches the active pointer. */
export async function seedVersion(
  db: PrismaClient | TransactionClient,
  version: {
    workspaceId: string;
    id: PolicyVersionId;
    versionNo: number;
    status: PolicyStatus;
    bundle?: Uint8Array<ArrayBuffer>;
  },
): Promise<void> {
  const { workspaceId, id, versionNo, status, bundle } = version;
  await db.$executeRaw`
    INSERT INTO policy_versions (id, workspace_id, version_no, status, created_by, updated_at)
    VALUES (${id.value}::uuid, ${workspaceId}::uuid, ${versionNo}::int, ${PolicyStatuses.DRAFT},
            ${USER_A}::uuid, now())`;
  if (status === PolicyStatuses.PUBLISHED || status === PolicyStatuses.SUPERSEDED) {
    await publishVersion(db, workspaceId, id, bundle);
  }
  if (status === PolicyStatuses.SUPERSEDED || status === PolicyStatuses.DISCARDED) {
    await db.$executeRaw`
      UPDATE policy_versions SET status = ${status} WHERE id = ${id.value}::uuid`;
  }
}

/** Returns once that many queries of `s4_app` wait for a lock, so a race surely overlaps. */
export async function untilAppWaitsForLock(admin: PrismaClient, queries = 1): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const rows = await admin.$queryRaw<{ waiting: bigint }[]>`
      SELECT count(*) AS waiting FROM pg_stat_activity
      WHERE usename = 's4_app' AND datname = current_database() AND wait_event_type = 'Lock'`;
    if ((rows[0]?.waiting ?? 0n) >= BigInt(queries)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("test setup: no query of s4_app waited for a lock");
}
