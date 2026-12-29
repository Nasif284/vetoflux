import { Membership } from "../../../domain/entities/membership.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import type { IClock } from "../../ports/services/clock.port.ts";
import type { IIdGenerator } from "../../ports/services/id-generator.port.ts";
import type { IWorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  ICreateWorkspace,
  ICreateWorkspaceInput,
  ICreateWorkspaceResult,
} from "../../ports/use-cases/workspaces/create-workspace.use-case.port.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { ConfigChangeEventTypes } from "../../../domain/enums/config-change-event-type.enum.ts";
import { ConfigChangeEntityTypes } from "../../../domain/enums/config-change-entity-type.enum.ts";
import { Roles } from "../../../domain/enums/role.enum.ts";
import { toCreateWorkspaceResult } from "../../mappers/create-workspace-result.mapper.ts";

const IDEMPOTENCY_SCOPE = "POST /workspaces";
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

function isCreateWorkspaceResult(value: unknown): value is ICreateWorkspaceResult {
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
    fields.myRole === Roles.OWNER
  );
}

export class CreateWorkspaceUseCase implements ICreateWorkspace {
  readonly #transaction: IWorkspacesTransaction;
  readonly #ids: IIdGenerator;
  readonly #clock: IClock;
  readonly #settings: { workspacesPerUser: number };

  constructor(deps: {
    transaction: IWorkspacesTransaction;
    ids: IIdGenerator;
    clock: IClock;
    settings: { workspacesPerUser: number };
  }) {
    this.#transaction = deps.transaction;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#settings = deps.settings;
  }

  async execute(input: ICreateWorkspaceInput): Promise<ICreateWorkspaceResult> {
    const slug = WorkspaceSlug.create(input.slug);
    const name = WorkspaceName.create(input.name);
    const timeZone = TimeZone.create(input.timeZone ?? DEFAULT_TIME_ZONE);
    const workspaceId = WorkspaceId.create(this.#ids.newId());
    const { userId } = input;

    return this.#transaction.asNewWorkspace(workspaceId, userId, async (repositories) => {
      const now = this.#clock.now();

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
          throw WorkspacesErrors.idempotencyKeyReused();
        }
        if (claim.status === "replay") {
          if (!isCreateWorkspaceResult(claim.result)) {
            throw WorkspacesErrors.idempotencyResultUnreadable();
          }
          return claim.result;
        }
        claimedKeyId = claim.id;
      }

      const created = await repositories.workspaces.countCreatedBy(userId);
      if (created >= this.#settings.workspacesPerUser) {
        throw WorkspacesErrors.workspaceLimitReached();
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
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.WORKSPACE_CREATED,
        entityType: ConfigChangeEntityTypes.WORKSPACE,
        entityId: workspaceId.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: ["slug", "name", "time_zone"],
        summary: "Workspace created.",
        occurredAt: now,
      });

      const result = toCreateWorkspaceResult(workspace);
      if (claimedKeyId !== null) {
        await repositories.idempotencyKeys.complete(claimedKeyId, result);
      }
      return result;
    });
  }
}
