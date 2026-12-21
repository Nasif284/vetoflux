import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentKeyMode } from "../enums/agent-key-mode.enum.ts";
import { AgentKeyStates, type AgentKeyState } from "../enums/agent-key-state.enum.ts";
import type { KeyRevokeReason } from "../enums/key-revoke-reason.enum.ts";
import { AgentsErrors } from "../errors/agents.errors.ts";
import type { AgentId } from "../value-objects/agent-id.value-object.ts";
import type { AgentKeyId } from "../value-objects/agent-key-id.value-object.ts";
import type { AgentKeyPrefix } from "../value-objects/agent-key-prefix.value-object.ts";

const MAX_LIFETIME_MS = 365 * 24 * 60 * 60 * 1000;

interface AgentKeyRecord {
  id: AgentKeyId;
  workspaceId: WorkspaceId;
  agentId: AgentId;
  mode: AgentKeyMode;
  prefix: AgentKeyPrefix;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  revokedBy: UserId | null;
  revokeReason: KeyRevokeReason | null;
  // Null once that user's row is deleted (ON DELETE SET NULL); the row must stay usable.
  createdBy: UserId | null;
  createdAt: Date;
}

export interface IssueAgentKeyInput {
  id: AgentKeyId;
  workspaceId: WorkspaceId;
  agentId: AgentId;
  mode: AgentKeyMode;
  prefix: AgentKeyPrefix;
  expiresAt: Date | null;
  now: Date;
  createdBy: UserId;
}

export type RestoreAgentKeyInput = AgentKeyRecord;

function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

// Security: holds no hash; the repository gets the hash on insert and no read returns it.
export class AgentKey {
  readonly #state: AgentKeyRecord;

  private constructor(state: AgentKeyRecord) {
    this.#state = state;
  }

  /** Throws unless `expiresAt` is null, or after `now` and at most 365 days ahead. */
  static assertValidExpiry(expiresAt: Date | null, now: Date): void {
    if (expiresAt === null) {
      return;
    }
    const lifetime = expiresAt.getTime() - now.getTime();
    // Security: an Invalid Date gives NaN, which passes both comparisons below; refuse it first.
    if (!Number.isFinite(lifetime) || lifetime <= 0 || lifetime > MAX_LIFETIME_MS) {
      throw AgentsErrors.keyExpiryInvalid();
    }
  }

  static issue(input: IssueAgentKeyInput): AgentKey {
    AgentKey.assertValidExpiry(input.expiresAt, input.now);
    if (input.prefix.mode !== input.mode) {
      throw AgentsErrors.keyMaterialInvalid();
    }
    return new AgentKey({
      id: input.id,
      workspaceId: input.workspaceId,
      agentId: input.agentId,
      mode: input.mode,
      prefix: input.prefix,
      expiresAt: copyDate(input.expiresAt),
      lastUsedAt: null,
      revokedAt: null,
      revokedBy: null,
      revokeReason: null,
      createdBy: input.createdBy,
      createdAt: copyDate(input.now),
    });
  }

  static restore(input: RestoreAgentKeyInput): AgentKey {
    return new AgentKey({
      ...input,
      expiresAt: copyDate(input.expiresAt),
      lastUsedAt: copyDate(input.lastUsedAt),
      revokedAt: copyDate(input.revokedAt),
      createdAt: copyDate(input.createdAt),
    });
  }

  get id(): AgentKeyId {
    return this.#state.id;
  }

  get workspaceId(): WorkspaceId {
    return this.#state.workspaceId;
  }

  get agentId(): AgentId {
    return this.#state.agentId;
  }

  get mode(): AgentKeyMode {
    return this.#state.mode;
  }

  get prefix(): AgentKeyPrefix {
    return this.#state.prefix;
  }

  get expiresAt(): Date | null {
    return copyDate(this.#state.expiresAt);
  }

  get lastUsedAt(): Date | null {
    return copyDate(this.#state.lastUsedAt);
  }

  get revokedAt(): Date | null {
    return copyDate(this.#state.revokedAt);
  }

  get revokedBy(): UserId | null {
    return this.#state.revokedBy;
  }

  get revokeReason(): KeyRevokeReason | null {
    return this.#state.revokeReason;
  }

  get createdBy(): UserId | null {
    return this.#state.createdBy;
  }

  get createdAt(): Date {
    return copyDate(this.#state.createdAt);
  }

  /** Revokes once; a revoked key is never changed again (the database enforces it too). */
  revoke(by: UserId, reason: KeyRevokeReason, now: Date): void {
    if (this.#state.revokedAt !== null) {
      throw AgentsErrors.keyAlreadyRevoked();
    }
    this.#state.revokedAt = copyDate(now);
    this.#state.revokedBy = by;
    this.#state.revokeReason = reason;
  }

  /** Revoked wins over expired; a key is expired from the exact instant of `expiresAt`. */
  stateAt(now: Date): AgentKeyState {
    if (this.#state.revokedAt !== null) {
      return AgentKeyStates.REVOKED;
    }
    const { expiresAt } = this.#state;
    if (expiresAt !== null && now.getTime() >= expiresAt.getTime()) {
      return AgentKeyStates.EXPIRED;
    }
    return AgentKeyStates.ACTIVE;
  }

  isActiveAt(now: Date): boolean {
    return this.stateAt(now) === AgentKeyStates.ACTIVE;
  }
}
