import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { TimeZone } from "../value-objects/time-zone.value-object.ts";
import type { WorkspaceId } from "../value-objects/workspace-id.value-object.ts";
import type { WorkspaceName } from "../value-objects/workspace-name.value-object.ts";
import type { WorkspaceSlug } from "../value-objects/workspace-slug.value-object.ts";

// The same lists as the CHECK constraints on the workspaces table.
export const WORKSPACE_STATUSES = ["active", "suspended", "archived"] as const;
export const FAIL_MODES = ["closed", "open"] as const;
export const AUDIT_RETENTION_CLASSES = ["30d", "1y", "3y", "7y"] as const;

export type WorkspaceStatus = (typeof WORKSPACE_STATUSES)[number];
export type FailMode = (typeof FAIL_MODES)[number];
export type AuditRetentionClass = (typeof AUDIT_RETENTION_CLASSES)[number];

interface WorkspaceState {
  id: WorkspaceId;
  slug: WorkspaceSlug;
  name: WorkspaceName;
  timeZone: TimeZone;
  status: WorkspaceStatus;
  failModeWriteTools: FailMode;
  failModeReadTools: FailMode;
  auditRetentionClass: AuditRetentionClass;
  // Money in millionths of a unit, as a bigint so large budgets never lose precision.
  // null means no daily cap.
  dailyBudgetMicros: bigint | null;
  restoreLlmReplies: boolean;
  configVersion: number;
  createdBy: UserId;
  createdAt: Date;
  archivedAt: Date | null;
  version: number;
}

export interface CreateWorkspaceInput {
  id: WorkspaceId;
  slug: WorkspaceSlug;
  name: WorkspaceName;
  timeZone: TimeZone;
  createdBy: UserId;
  now: Date;
}

/** Every stored field, for loading a workspace back from storage. */
export type RestoreWorkspaceInput = WorkspaceState;

// Dates are mutable objects, so they are copied on the way in and out to keep the state private.
function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

export class Workspace {
  readonly #state: WorkspaceState;

  private constructor(state: WorkspaceState) {
    this.#state = state;
  }

  // A new workspace takes the database defaults. Write tools fail closed: if the gateway cannot
  // reach a verdict, a tool that changes something is blocked. Read tools fail open.
  static create(input: CreateWorkspaceInput): Workspace {
    return new Workspace({
      id: input.id,
      slug: input.slug,
      name: input.name,
      timeZone: input.timeZone,
      status: "active",
      failModeWriteTools: "closed",
      failModeReadTools: "open",
      auditRetentionClass: "1y",
      dailyBudgetMicros: null,
      restoreLlmReplies: true,
      configVersion: 0,
      createdBy: input.createdBy,
      createdAt: copyDate(input.now),
      archivedAt: null,
      version: 1,
    });
  }

  // Loads a stored workspace as it is: rules apply when it was created or changed, not when read.
  static restore(input: RestoreWorkspaceInput): Workspace {
    return new Workspace({
      ...input,
      createdAt: copyDate(input.createdAt),
      archivedAt: copyDate(input.archivedAt),
    });
  }

  get id(): WorkspaceId {
    return this.#state.id;
  }

  get slug(): WorkspaceSlug {
    return this.#state.slug;
  }

  get name(): WorkspaceName {
    return this.#state.name;
  }

  get timeZone(): TimeZone {
    return this.#state.timeZone;
  }

  get status(): WorkspaceStatus {
    return this.#state.status;
  }

  get failModeWriteTools(): FailMode {
    return this.#state.failModeWriteTools;
  }

  get failModeReadTools(): FailMode {
    return this.#state.failModeReadTools;
  }

  get auditRetentionClass(): AuditRetentionClass {
    return this.#state.auditRetentionClass;
  }

  get dailyBudgetMicros(): bigint | null {
    return this.#state.dailyBudgetMicros;
  }

  get restoreLlmReplies(): boolean {
    return this.#state.restoreLlmReplies;
  }

  get configVersion(): number {
    return this.#state.configVersion;
  }

  get createdBy(): UserId {
    return this.#state.createdBy;
  }

  get createdAt(): Date {
    return copyDate(this.#state.createdAt);
  }

  get archivedAt(): Date | null {
    return copyDate(this.#state.archivedAt);
  }

  get version(): number {
    return this.#state.version;
  }

  // Security: compared against "active" itself, so any other status, including one added later,
  // counts as inactive and is denied.
  isActive(): boolean {
    return this.#state.status === "active";
  }
}
