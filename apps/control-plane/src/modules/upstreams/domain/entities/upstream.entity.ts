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

interface IUpstreamState {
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
  createdBy: UserId | null;
  updatedBy: UserId | null;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  version: number;
}

export interface ICreateUpstreamInput {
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

export type RestoreUpstreamInput = IUpstreamState;

export interface IUpstreamSettingsPatch {
  baseUrl?: UpstreamBaseUrl | null;
  transport?: UpstreamTransport | null;
  status?: UpstreamStatus;
  credential?: UpstreamCredential;
}

export interface IUpstreamAuthChange {
  authType: AuthType;
  authHeaderName: AuthHeaderName | null;
  credential: UpstreamCredential | null;
}

interface IShape {
  kind: UpstreamKind;
  provider: LlmProvider | null;
  baseUrl: UpstreamBaseUrl | null;
  transport: UpstreamTransport | null;
  authType: AuthType;
}

export interface IUpstreamSettings extends IShape {
  authHeaderName: AuthHeaderName | null;
  credential: UpstreamCredential | null;
}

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

function checkLlmShape(shape: IShape): void {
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

function checkRemoteShape(shape: IShape): void {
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

function checkLocalShape(shape: IShape): void {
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
  if (shape.authType !== AuthTypes.NONE) {
    throw UpstreamsErrors.settingsInvalid("authType", ErrorRules.ONE_OF);
  }
}

function checkShape(shape: IShape): void {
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
  readonly #state: IUpstreamState;

  private constructor(state: IUpstreamState) {
    this.#state = state;
  }

  /** The rules for a new upstream; a connection test uses them without creating one. */
  static checkSettings(settings: IUpstreamSettings): void {
    checkShape(settings);
    checkHeaderName(settings.authType, settings.authHeaderName);
    checkCredential(settings.authType, settings.credential, true);
  }

  static create(input: ICreateUpstreamInput): Upstream {
    Upstream.checkSettings(input);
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

  changeSettings(
    patch: IUpstreamSettingsPatch,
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
    const urlChanged = !sameUrl(baseUrl, this.#state.baseUrl);
    const holdsCredential = this.#state.authType !== AuthTypes.NONE;
    // Security: a path can name another tenant's server, so the credential never follows a new URL.
    if (urlChanged && holdsCredential && patch.credential === undefined) {
      throw UpstreamsErrors.credentialRequiredForNewUrl();
    }
    checkCredential(this.#state.authType, patch.credential ?? null, false);

    const changedFields: string[] = [];
    if (urlChanged) changedFields.push("baseUrl");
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

  changeAuth(change: IUpstreamAuthChange, actor: UserId, now: Date): void {
    this.#assertNotArchived();
    checkShape({ ...this.#state, authType: change.authType });
    checkHeaderName(change.authType, change.authHeaderName);
    checkCredential(change.authType, change.credential, true);
    this.#state.authType = change.authType;
    this.#state.authHeaderName = change.authHeaderName;
    this.#touch(actor, now);
  }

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
