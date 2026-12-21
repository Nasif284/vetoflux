import { ErrorRules } from "@vetoflux/errors";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AuthTypes, type AuthType } from "../enums/auth-type.enum.ts";
import type { LlmProvider } from "../enums/llm-provider.enum.ts";
import { UpstreamKinds, type UpstreamKind } from "../enums/upstream-kind.enum.ts";
import { UpstreamStatuses, type UpstreamStatus } from "../enums/upstream-status.enum.ts";
import { UpstreamTransports, type UpstreamTransport } from "../enums/upstream-transport.enum.ts";
import { UpstreamsErrors } from "../errors/upstreams.errors.ts";
import type { AuthHeaderName } from "../value-objects/auth-header-name.value-object.ts";
import type { UpstreamBaseUrl } from "../value-objects/upstream-base-url.value-object.ts";
import type { UpstreamCredential } from "../value-objects/upstream-credential.value-object.ts";
import type { UpstreamId } from "../value-objects/upstream-id.value-object.ts";
import type { UpstreamName } from "../value-objects/upstream-name.value-object.ts";

interface UpstreamState {
  id: UpstreamId;
  workspaceId: WorkspaceId;
  name: UpstreamName;
  kind: UpstreamKind;
  provider: LlmProvider | null;
  baseUrl: UpstreamBaseUrl | null;
  transport: UpstreamTransport | null;
  authType: AuthType;
  authHeaderName: AuthHeaderName | null;
  status: UpstreamStatus;
  lastSyncedAt: Date | null;
  // Null once that user's row is deleted (ON DELETE SET NULL); the row must stay usable.
  createdBy: UserId | null;
  updatedBy: UserId | null;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  version: number;
}

export interface CreateUpstreamInput {
  id: UpstreamId;
  workspaceId: WorkspaceId;
  name: UpstreamName;
  kind: UpstreamKind;
  provider: LlmProvider | null;
  baseUrl: UpstreamBaseUrl | null;
  transport: UpstreamTransport | null;
  authType: AuthType;
  authHeaderName: AuthHeaderName | null;
  credential: UpstreamCredential | null;
  createdBy: UserId;
  now: Date;
}

export type RestoreUpstreamInput = UpstreamState;

export interface UpstreamSettingsPatch {
  baseUrl?: UpstreamBaseUrl | null;
  transport?: UpstreamTransport | null;
  status?: UpstreamStatus;
  credential?: UpstreamCredential;
}

export interface UpstreamAuthChange {
  authType: AuthType;
  authHeaderName: AuthHeaderName | null;
  credential: UpstreamCredential | null;
}

interface Shape {
  kind: UpstreamKind;
  provider: LlmProvider | null;
  baseUrl: UpstreamBaseUrl | null;
  transport: UpstreamTransport | null;
  authType: AuthType;
}

// Statuses an admin may set; `unreachable` is only ever set by the sync job.
const SETTABLE_STATUSES: readonly UpstreamStatus[] = [
  UpstreamStatuses.ACTIVE,
  UpstreamStatuses.DISABLED,
];
const REMOTE_TRANSPORTS: readonly UpstreamTransport[] = [
  UpstreamTransports.STREAMABLE_HTTP,
  UpstreamTransports.SSE,
];

function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

function checkLlmShape(shape: Shape): void {
  if (shape.provider === null) {
    throw UpstreamsErrors.settingsInvalid("provider", ErrorRules.REQUIRED);
  }
  if (shape.transport !== null) {
    throw UpstreamsErrors.settingsInvalid("transport", ErrorRules.NOT_ALLOWED);
  }
  if (shape.baseUrl === null) {
    throw UpstreamsErrors.settingsInvalid("baseUrl", ErrorRules.REQUIRED);
  }
}

function checkRemoteShape(shape: Shape): void {
  if (shape.baseUrl === null) {
    throw UpstreamsErrors.settingsInvalid("baseUrl", ErrorRules.REQUIRED);
  }
  if (shape.transport === null) {
    throw UpstreamsErrors.settingsInvalid("transport", ErrorRules.REQUIRED);
  }
  if (!REMOTE_TRANSPORTS.includes(shape.transport)) {
    throw UpstreamsErrors.settingsInvalid("transport", ErrorRules.ONE_OF);
  }
  if (shape.provider !== null) {
    throw UpstreamsErrors.settingsInvalid("provider", ErrorRules.NOT_ALLOWED);
  }
}

function checkLocalShape(shape: Shape): void {
  if (shape.baseUrl !== null) {
    throw UpstreamsErrors.settingsInvalid("baseUrl", ErrorRules.NOT_ALLOWED);
  }
  if (shape.transport === null) {
    throw UpstreamsErrors.settingsInvalid("transport", ErrorRules.REQUIRED);
  }
  if (shape.transport !== UpstreamTransports.STDIO) {
    throw UpstreamsErrors.settingsInvalid("transport", ErrorRules.ONE_OF);
  }
  if (shape.provider !== null) {
    throw UpstreamsErrors.settingsInvalid("provider", ErrorRules.NOT_ALLOWED);
  }
  // A local server is started by S1 on the same host: there is nothing to authenticate to.
  if (shape.authType !== AuthTypes.NONE) {
    throw UpstreamsErrors.settingsInvalid("authType", ErrorRules.ONE_OF);
  }
}

function checkShape(shape: Shape): void {
  if (shape.kind === UpstreamKinds.LLM_PROVIDER) {
    checkLlmShape(shape);
  } else if (shape.kind === UpstreamKinds.MCP_REMOTE) {
    checkRemoteShape(shape);
  } else {
    checkLocalShape(shape);
  }
}

function checkHeaderName(authType: AuthType, authHeaderName: AuthHeaderName | null): void {
  if (authType === AuthTypes.CUSTOM_HEADER && authHeaderName === null) {
    throw UpstreamsErrors.settingsInvalid("authHeaderName", ErrorRules.REQUIRED);
  }
  if (authType !== AuthTypes.CUSTOM_HEADER && authHeaderName !== null) {
    throw UpstreamsErrors.settingsInvalid("authHeaderName", ErrorRules.NOT_ALLOWED);
  }
}

// `required`: a new auth type needs its credential; a settings patch may leave it out.
function checkCredential(
  authType: AuthType,
  credential: UpstreamCredential | null,
  required: boolean,
): void {
  if (authType === AuthTypes.NONE) {
    if (credential !== null) {
      throw UpstreamsErrors.credentialNotAllowed();
    }
    return;
  }
  if (credential === null) {
    if (required) {
      throw UpstreamsErrors.credentialRequired();
    }
    return;
  }
  if (credential.authType !== authType) {
    throw UpstreamsErrors.settingsInvalid("authType", ErrorRules.ONE_OF);
  }
}

function sameUrl(a: UpstreamBaseUrl | null, b: UpstreamBaseUrl | null): boolean {
  return a === null || b === null ? a === b : a.equals(b);
}

export class Upstream {
  readonly #state: UpstreamState;

  private constructor(state: UpstreamState) {
    this.#state = state;
  }

  static create(input: CreateUpstreamInput): Upstream {
    checkShape(input);
    checkHeaderName(input.authType, input.authHeaderName);
    checkCredential(input.authType, input.credential, true);
    return new Upstream({
      id: input.id,
      workspaceId: input.workspaceId,
      name: input.name,
      kind: input.kind,
      provider: input.provider,
      baseUrl: input.baseUrl,
      transport: input.transport,
      authType: input.authType,
      authHeaderName: input.authHeaderName,
      status: UpstreamStatuses.ACTIVE,
      lastSyncedAt: null,
      createdBy: input.createdBy,
      updatedBy: input.createdBy,
      createdAt: copyDate(input.now),
      updatedAt: copyDate(input.now),
      archivedAt: null,
      version: 1,
    });
  }

  static restore(input: RestoreUpstreamInput): Upstream {
    return new Upstream({
      ...input,
      lastSyncedAt: copyDate(input.lastSyncedAt),
      createdAt: copyDate(input.createdAt),
      updatedAt: copyDate(input.updatedAt),
      archivedAt: copyDate(input.archivedAt),
    });
  }

  get id(): UpstreamId {
    return this.#state.id;
  }

  get workspaceId(): WorkspaceId {
    return this.#state.workspaceId;
  }

  get name(): UpstreamName {
    return this.#state.name;
  }

  get kind(): UpstreamKind {
    return this.#state.kind;
  }

  get provider(): LlmProvider | null {
    return this.#state.provider;
  }

  get baseUrl(): UpstreamBaseUrl | null {
    return this.#state.baseUrl;
  }

  get transport(): UpstreamTransport | null {
    return this.#state.transport;
  }

  get authType(): AuthType {
    return this.#state.authType;
  }

  get authHeaderName(): AuthHeaderName | null {
    return this.#state.authHeaderName;
  }

  get status(): UpstreamStatus {
    return this.#state.status;
  }

  get lastSyncedAt(): Date | null {
    return copyDate(this.#state.lastSyncedAt);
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
    patch: UpstreamSettingsPatch,
    expectedVersion: number,
    actor: UserId,
    now: Date,
  ): { changedFields: string[] } {
    this.#assertNotArchived();
    if (expectedVersion !== this.#state.version) {
      throw UpstreamsErrors.versionConflict();
    }
    if (patch.status !== undefined && !SETTABLE_STATUSES.includes(patch.status)) {
      throw UpstreamsErrors.settingsInvalid("status", ErrorRules.ONE_OF);
    }
    const baseUrl = patch.baseUrl === undefined ? this.#state.baseUrl : patch.baseUrl;
    const transport = patch.transport === undefined ? this.#state.transport : patch.transport;
    const status = patch.status ?? this.#state.status;
    checkShape({ ...this.#state, baseUrl, transport });
    const current = this.#state.baseUrl;
    // Security: the old credential must not follow the upstream to another server (Q9).
    const originMoved =
      current !== null && baseUrl !== null && current.origin() !== baseUrl.origin();
    const holdsCredential = this.#state.authType !== AuthTypes.NONE;
    if (originMoved && holdsCredential && patch.credential === undefined) {
      throw UpstreamsErrors.credentialRequiredForNewOrigin();
    }
    checkCredential(this.#state.authType, patch.credential ?? null, false);

    const changedFields: string[] = [];
    if (!sameUrl(baseUrl, this.#state.baseUrl)) changedFields.push("baseUrl");
    if (transport !== this.#state.transport) changedFields.push("transport");
    if (status !== this.#state.status) changedFields.push("status");
    if (patch.credential !== undefined) changedFields.push("credential");
    if (changedFields.length === 0) {
      return { changedFields };
    }
    this.#state.baseUrl = baseUrl;
    this.#state.transport = transport;
    this.#state.status = status;
    this.#touch(actor, now);
    return { changedFields };
  }

  /** Switches the auth type with its new credential, as a rotation does. */
  changeAuth(change: UpstreamAuthChange, actor: UserId, now: Date): void {
    this.#assertNotArchived();
    checkShape({ ...this.#state, authType: change.authType });
    checkHeaderName(change.authType, change.authHeaderName);
    checkCredential(change.authType, change.credential, true);
    this.#state.authType = change.authType;
    this.#state.authHeaderName = change.authHeaderName;
    this.#touch(actor, now);
  }

  /** Archives the upstream; refused while any agent still has a grant to it. */
  archive(now: Date, grantCount: number, actor: UserId): void {
    this.#assertNotArchived();
    if (grantCount > 0) {
      throw UpstreamsErrors.upstreamInUse();
    }
    this.#state.archivedAt = copyDate(now);
    this.#touch(actor, now);
  }

  #assertNotArchived(): void {
    if (this.isArchived()) {
      throw UpstreamsErrors.upstreamArchived();
    }
  }

  #touch(actor: UserId, now: Date): void {
    this.#state.updatedBy = actor;
    this.#state.updatedAt = copyDate(now);
    this.#state.version += 1;
  }
}
