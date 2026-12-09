import { DomainError } from "@vetoflux/errors";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { IdGenerator } from "../../ports/services/id-generator.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";

export interface CreateWorkspaceInput {
  userId: UserId;
  slug: string;
  name: string;
  /** An IANA zone name; `UTC` when not given. */
  timeZone?: string;
  ip: string | null;
  /** Present when the request carried an `Idempotency-Key` header. */
  idempotency?: { key: string; requestHash: Uint8Array };
}

/** Plain JSON, so it can be stored for an `Idempotency-Key` replay (spec §3.9). */
export interface CreateWorkspaceResult {
  /** The database UUID, without `ws_`. */
  id: string;
  slug: string;
  name: string;
  timeZone: string;
  status: string;
  failModeWriteTools: string;
  failModeReadTools: string;
  auditRetentionClass: string;
  /** A decimal string, because JSON has no bigint; null means no cap. */
  dailyBudgetMicros: string | null;
  restoreLlmReplies: boolean;
  configVersion: number;
  /** ISO 8601. */
  createdAt: string;
  version: number;
  myRole: "owner";
}

// A key belongs to one user and one route (spec §3.9).
const IDEMPOTENCY_SCOPE = "POST /workspaces";
// The database default for `workspaces.time_zone`.
const DEFAULT_TIME_ZONE = "UTC";

const STRING_FIELDS = [
  "id",
  "slug",
  "name",
  "timeZone",
  "status",
  "failModeWriteTools",
  "failModeReadTools",
  "auditRetentionClass",
  "createdAt",
] as const;

function toResult(workspace: Workspace): CreateWorkspaceResult {
  return {
    id: workspace.id.value,
    slug: workspace.slug.value,
    name: workspace.name.value,
    timeZone: workspace.timeZone.value,
    status: workspace.status,
    failModeWriteTools: workspace.failModeWriteTools,
    failModeReadTools: workspace.failModeReadTools,
    auditRetentionClass: workspace.auditRetentionClass,
    dailyBudgetMicros: workspace.dailyBudgetMicros?.toString() ?? null,
    restoreLlmReplies: workspace.restoreLlmReplies,
    configVersion: workspace.configVersion,
    createdAt: workspace.createdAt.toISOString(),
    version: workspace.version,
    myRole: "owner",
  };
}

function isCreateWorkspaceResult(value: unknown): value is CreateWorkspaceResult {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const fields = value as Record<string, unknown>;
  return (
    STRING_FIELDS.every((field) => typeof fields[field] === "string") &&
    (fields.dailyBudgetMicros === null || typeof fields.dailyBudgetMicros === "string") &&
    typeof fields.restoreLlmReplies === "boolean" &&
    typeof fields.configVersion === "number" &&
    typeof fields.version === "number" &&
    fields.myRole === "owner"
  );
}

export class CreateWorkspace {
  readonly #transaction: WorkspacesTransaction;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;
  readonly #settings: { workspacesPerUser: number };

  constructor(deps: {
    transaction: WorkspacesTransaction;
    ids: IdGenerator;
    clock: Clock;
    settings: { workspacesPerUser: number };
  }) {
    this.#transaction = deps.transaction;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#settings = deps.settings;
  }

  async execute(input: CreateWorkspaceInput): Promise<CreateWorkspaceResult> {
    const slug = WorkspaceSlug.create(input.slug);
    const name = WorkspaceName.create(input.name);
    const timeZone = TimeZone.create(input.timeZone ?? DEFAULT_TIME_ZONE);
    const workspaceId = WorkspaceId.create(this.#ids.newId());
    const { userId } = input;

    return this.#transaction.asNewWorkspace(workspaceId, userId, async (repositories) => {
      const now = this.#clock.now();

      // Claimed before any other write, so a concurrent request with the same key waits here.
      let claimedKeyId: string | null = null;
      if (input.idempotency !== undefined) {
        const claim = await repositories.idempotencyKeys.claim({
          userId,
          scope: IDEMPOTENCY_SCOPE,
          key: input.idempotency.key,
          requestHash: input.idempotency.requestHash,
          now,
        });
        if (claim.status === "mismatch") {
          throw new DomainError(
            "VF_CONFLICT",
            "Idempotency-Key was used with a different request.",
          );
        }
        if (claim.status === "replay") {
          // Security: stored data is checked before it is returned, so a bad row fails closed.
          if (!isCreateWorkspaceResult(claim.result)) {
            throw new DomainError("VF_INTERNAL", "A stored Idempotency-Key result is unreadable.");
          }
          return claim.result;
        }
        claimedKeyId = claim.id;
      }

      // Two concurrent requests can each pass this count; the cap is a limit on abuse, not an
      // invariant, so one extra workspace in that race is accepted.
      const created = await repositories.workspaces.countCreatedBy(userId);
      if (created >= this.#settings.workspacesPerUser) {
        throw new DomainError("VF_RATE_LIMITED", "You have created the most workspaces allowed.");
      }

      const workspace = Workspace.create({
        id: workspaceId,
        slug,
        name,
        timeZone,
        createdBy: userId,
        now,
      });
      await repositories.workspaces.add(workspace);
      await repositories.memberships.add(
        Membership.grantOwner({
          id: MembershipId.create(this.#ids.newId()),
          workspaceId,
          userId,
          now,
        }),
      );
      // Security: the event goes to the audit ledger, so it names fields, never their values.
      await repositories.configChanges.record({
        workspaceId,
        eventType: "workspace.created",
        entityType: "workspace",
        entityId: workspaceId.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: ["slug", "name", "time_zone"],
        summary: "Workspace created.",
        occurredAt: now,
      });

      const result = toResult(workspace);
      if (claimedKeyId !== null) {
        await repositories.idempotencyKeys.complete(claimedKeyId, result);
      }
      return result;
    });
  }
}
