import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentEnvironment } from "../enums/agent-environment.enum.ts";
import { AgentStatuses, type AgentStatus } from "../enums/agent-status.enum.ts";
import { AgentsErrors } from "../errors/agents.errors.ts";
import type { AgentDescription } from "../value-objects/agent-description.value-object.ts";
import type { AgentId } from "../value-objects/agent-id.value-object.ts";
import type { AgentLimits, AgentLimitsInput } from "../value-objects/agent-limits.value-object.ts";
import type { AgentName } from "../value-objects/agent-name.value-object.ts";

const MAX_ACTIVE_KEYS = 2;

interface AgentState {
  id: AgentId;
  workspaceId: WorkspaceId;
  name: AgentName;
  description: AgentDescription;
  environment: AgentEnvironment;
  status: AgentStatus;
  limits: AgentLimits;
  // Null once that user's row is deleted (ON DELETE SET NULL); the row must stay usable.
  createdBy: UserId | null;
  updatedBy: UserId | null;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  version: number;
}

export interface CreateAgentInput {
  id: AgentId;
  workspaceId: WorkspaceId;
  name: AgentName;
  description: AgentDescription;
  environment: AgentEnvironment;
  limits: AgentLimits;
  createdBy: UserId;
  now: Date;
}

export type RestoreAgentInput = AgentState;

export interface AgentSettingsPatch {
  description?: AgentDescription;
  environment?: AgentEnvironment;
  status?: AgentStatus;
  limits?: Partial<AgentLimitsInput>;
}

function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

export class Agent {
  readonly #state: AgentState;

  private constructor(state: AgentState) {
    this.#state = state;
  }

  static create(input: CreateAgentInput): Agent {
    return new Agent({
      id: input.id,
      workspaceId: input.workspaceId,
      name: input.name,
      description: input.description,
      environment: input.environment,
      status: AgentStatuses.ACTIVE,
      limits: input.limits,
      createdBy: input.createdBy,
      updatedBy: input.createdBy,
      createdAt: copyDate(input.now),
      updatedAt: copyDate(input.now),
      archivedAt: null,
      version: 1,
    });
  }

  static restore(input: RestoreAgentInput): Agent {
    return new Agent({
      ...input,
      createdAt: copyDate(input.createdAt),
      updatedAt: copyDate(input.updatedAt),
      archivedAt: copyDate(input.archivedAt),
    });
  }

  get id(): AgentId {
    return this.#state.id;
  }

  get workspaceId(): WorkspaceId {
    return this.#state.workspaceId;
  }

  get name(): AgentName {
    return this.#state.name;
  }

  get description(): AgentDescription {
    return this.#state.description;
  }

  get environment(): AgentEnvironment {
    return this.#state.environment;
  }

  get status(): AgentStatus {
    return this.#state.status;
  }

  get limits(): AgentLimits {
    return this.#state.limits;
  }

  get createdBy(): UserId | null {
    return this.#state.createdBy;
  }

  get updatedBy(): UserId | null {
    return this.#state.updatedBy;
  }

  get createdAt(): Date {
    return copyDate(this.#state.createdAt);
  }

  get updatedAt(): Date {
    return copyDate(this.#state.updatedAt);
  }

  get archivedAt(): Date | null {
    return copyDate(this.#state.archivedAt);
  }

  get version(): number {
    return this.#state.version;
  }

  isArchived(): boolean {
    return this.#state.archivedAt !== null;
  }

  /** Applies a settings patch; returns the names of the fields that changed (none: no bump). */
  changeSettings(
    patch: AgentSettingsPatch,
    expectedVersion: number,
    actor: UserId,
    now: Date,
  ): { changedFields: string[] } {
    this.#assertNotArchived();
    if (expectedVersion !== this.#state.version) {
      throw AgentsErrors.versionConflict();
    }
    // Validated before anything is applied, so a refused patch changes nothing.
    const limits =
      patch.limits === undefined ? this.#state.limits : this.#state.limits.with(patch.limits);
    const description = patch.description ?? this.#state.description;
    const environment = patch.environment ?? this.#state.environment;
    const status = patch.status ?? this.#state.status;

    const changedFields: string[] = [];
    if (!description.equals(this.#state.description)) changedFields.push("description");
    if (environment !== this.#state.environment) changedFields.push("environment");
    if (status !== this.#state.status) changedFields.push("status");
    changedFields.push(...limits.changedFieldsFrom(this.#state.limits));
    if (changedFields.length === 0) {
      return { changedFields };
    }
    this.#state.description = description;
    this.#state.environment = environment;
    this.#state.status = status;
    this.#state.limits = limits;
    this.#touch(actor, now);
    return { changedFields };
  }

  archive(now: Date, actor: UserId): void {
    this.#assertNotArchived();
    this.#state.archivedAt = copyDate(now);
    this.#touch(actor, now);
  }

  /** Throws unless a new key may be issued: the agent is not archived and has under two keys. */
  assertCanIssueKey(activeKeyCount: number): void {
    this.#assertNotArchived();
    if (activeKeyCount >= MAX_ACTIVE_KEYS) {
      throw AgentsErrors.keyLimitReached();
    }
  }

  #assertNotArchived(): void {
    if (this.isArchived()) {
      throw AgentsErrors.agentArchived();
    }
  }

  #touch(actor: UserId, now: Date): void {
    this.#state.updatedBy = actor;
    this.#state.updatedAt = copyDate(now);
    this.#state.version += 1;
  }
}
