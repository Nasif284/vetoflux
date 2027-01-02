import type { components } from "../../src/shared/api-client/schema.gen.ts";
import {
  addUpstreamDetails,
  authDetails,
  baseUrlDetails,
  credentialDetails,
  credentialHint,
  type FakeUpstreamRecord,
  newUpstreamRecord,
  type SeedUpstreamOptions,
  testConnectionDetails,
  toUpstreamResponse,
  UPSTREAM_KINDS,
  upstreamSettingsFrom,
} from "./fake-upstreams.ts";
import { type GrantSettings, readGrant } from "./fake-grants.ts";
import {
  DEFAULT_RULE_TEMPLATES,
  type FakeValidationOutcome,
  type IFakePolicyFailure,
  type IFakePolicyVersionRecord,
  type ISeedPolicyVersionOptions,
  readUpdateDraftRules,
  TEMPLATE_CATEGORIES,
  toPolicyRuleResponse,
  toPolicyVersionResponse,
  toPolicyVersionSummaryResponse,
} from "./fake-policies.ts";
import {
  applySync,
  approveFingerprint,
  currentFingerprint,
  type IFakeSyncFailure,
  type IFakeToolRecord,
  LABEL_FIELDS,
  newToolRecord,
  rejectFingerprint,
  type ISeedToolOptions,
  TOOL_STATUSES,
  type ToolDefinition,
  toFingerprintResponse,
  toToolResponse,
  touchTool,
} from "./fake-tools.ts";

type AcceptInviteRequest = components["schemas"]["AcceptInviteRequest"];
type AcceptInviteResponseEnvelope = components["schemas"]["AcceptInviteResponseEnvelope"];
type AgentDetailResponse = components["schemas"]["AgentDetailResponse"];
type AgentDetailResponseEnvelope = components["schemas"]["AgentDetailResponseEnvelope"];
type AgentKeyResponse = components["schemas"]["AgentKeyResponse"];
type AgentKeyResponseEnvelope = components["schemas"]["AgentKeyResponseEnvelope"];
type AgentKeyResponsePage = components["schemas"]["AgentKeyResponsePage"];
type AgentResponse = components["schemas"]["AgentResponse"];
type AgentResponseEnvelope = components["schemas"]["AgentResponseEnvelope"];
type AgentResponsePage = components["schemas"]["AgentResponsePage"];
type ChangeMemberRoleRequest = components["schemas"]["ChangeMemberRoleRequest"];
type CompleteSignUpRequest = components["schemas"]["CompleteSignUpRequest"];
type ConnectionTestResponseEnvelope = components["schemas"]["ConnectionTestResponseEnvelope"];
type CreateInviteRequest = components["schemas"]["CreateInviteRequest"];
type CreateWorkspaceRequest = components["schemas"]["CreateWorkspaceRequest"];
type CreatedAgentKeyResponseEnvelope = components["schemas"]["CreatedAgentKeyResponseEnvelope"];
type DraftValidationResponseEnvelope = components["schemas"]["DraftValidationResponseEnvelope"];
type ErrorCode = components["schemas"]["ErrorBody"]["code"];
type ErrorDetail = components["schemas"]["ErrorDetailResponse"];
type ErrorResponse = components["schemas"]["ErrorResponse"];
type GrantResponse = components["schemas"]["GrantResponse"];
type GrantResponseEnvelope = components["schemas"]["GrantResponseEnvelope"];
type InvitePreviewResponseEnvelope = components["schemas"]["InvitePreviewResponseEnvelope"];
type InviteResponse = components["schemas"]["InviteResponse"];
type InviteResponseEnvelope = components["schemas"]["InviteResponseEnvelope"];
type InviteResponsePage = components["schemas"]["InviteResponsePage"];
type InviteSignUpRequest = components["schemas"]["InviteSignUpRequest"];
type MeResponseEnvelope = components["schemas"]["MeResponseEnvelope"];
type MeWorkspace = components["schemas"]["MeWorkspace"];
type MemberInviterResponse = components["schemas"]["MemberInviterResponse"];
type MemberResponse = components["schemas"]["MemberResponse"];
type MemberResponsePage = components["schemas"]["MemberResponsePage"];
type MemberRoleResponseEnvelope = components["schemas"]["MemberRoleResponseEnvelope"];
type MessageResponse = components["schemas"]["MessageResponse"];
type MyInviteResponse = components["schemas"]["MyInviteResponse"];
type MyInviteResponsePage = components["schemas"]["MyInviteResponsePage"];
type PolicyVersionResponseEnvelope = components["schemas"]["PolicyVersionResponseEnvelope"];
type PolicyVersionSummaryResponsePage =
  components["schemas"]["PolicyVersionSummaryResponsePage"];
type RuleTemplateResponse = components["schemas"]["RuleTemplateResponse"];
type RuleTemplateResponsePage = components["schemas"]["RuleTemplateResponsePage"];
type SessionResponse = components["schemas"]["SessionResponse"];
type SessionResponseEnvelope = components["schemas"]["SessionResponseEnvelope"];
type SignInRequest = components["schemas"]["SignInRequest"];
type StartSignUpRequest = components["schemas"]["StartSignUpRequest"];
type SyncResultEnvelope = components["schemas"]["SyncResultResponseEnvelope"];
type ToolDetailResponseEnvelope = components["schemas"]["ToolDetailResponseEnvelope"];
type ToolFingerprintResponsePage = components["schemas"]["ToolFingerprintResponsePage"];
type ToolResponseEnvelope = components["schemas"]["ToolResponseEnvelope"];
type ToolResponsePage = components["schemas"]["ToolResponsePage"];
type UpstreamDetailResponseEnvelope = components["schemas"]["UpstreamDetailResponseEnvelope"];
type UpstreamResponseEnvelope = components["schemas"]["UpstreamResponseEnvelope"];
type UpstreamResponsePage = components["schemas"]["UpstreamResponsePage"];
type WorkspaceResponse = components["schemas"]["WorkspaceResponse"];
type WorkspaceResponseEnvelope = components["schemas"]["WorkspaceResponseEnvelope"];

type WorkspaceRole = MeWorkspace["role"];
type InviteRole = CreateInviteRequest["role"];
type WorkspaceStatus = WorkspaceResponse["status"];
type AgentEnvironment = AgentResponse["environment"];
type AgentStatus = AgentResponse["status"];
type AgentKeyMode = AgentKeyResponse["mode"];
type KeyRevokeReason = NonNullable<AgentKeyResponse["revokeReason"]>;

export type { FakeUpstreamRecord, SeedUpstreamOptions } from "./fake-upstreams.ts";
export type { IFakeToolRecord, ISeedToolOptions, ToolDefinition } from "./fake-tools.ts";
export type {
  FakeValidationOutcome,
  IFakePolicyFailure,
  IFakePolicyVersionRecord,
  ISeedPolicyRuleOptions,
  ISeedPolicyVersionOptions,
} from "./fake-policies.ts";

export interface IFakeUserRecord {
  readonly id: string;
  readonly email: string;
  readonly display_name: string;
  password: string;
  readonly email_verified_at: string;
  readonly workspaces: readonly MeWorkspace[];
}

export interface ISeedUserOptions {
  readonly id?: string;
  readonly email: string;
  readonly display_name?: string;
  readonly password?: string;
  readonly workspaces?: readonly MeWorkspace[];
}

export interface IFakeWorkspaceRecord {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly status: WorkspaceStatus;
  readonly timeZone: string;
  readonly auditRetentionClass: WorkspaceResponse["auditRetentionClass"];
  readonly configVersion: number;
  readonly createdAt: string;
  readonly dailyBudgetMicros: string | null;
  readonly failModeReadTools: WorkspaceResponse["failModeReadTools"];
  readonly failModeWriteTools: WorkspaceResponse["failModeWriteTools"];
  readonly restoreLlmReplies: boolean;
  readonly version: number;
}

export interface IFakeMemberRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly userId: string;
  readonly email: string;
  readonly displayName: string;
  role: WorkspaceRole;
  version: number;
  readonly joinedAt: string;
  readonly invitedBy: MemberInviterResponse | null;
}

export interface IFakeInviteRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly email: string;
  readonly role: InviteRole;
  readonly token: string;
  readonly createdAt: string;
  readonly createdBy: string;
  readonly expiresAt: string;
  expired: boolean;
  accepted: boolean;
  cancelled: boolean;
}

export interface ISeedWorkspaceOptions {
  readonly id?: string;
  readonly slug: string;
  readonly name: string;
  readonly timeZone?: string;
  readonly status?: WorkspaceStatus;
  readonly owner?: IFakeUserRecord;
}

export interface ISeedMemberOptions {
  readonly id?: string;
  readonly joinedAt?: string;
  readonly version?: number;
  readonly invitedBy?: MemberInviterResponse | null;
}

export interface ISeedInviteOptions {
  readonly id?: string;
  readonly email: string;
  readonly role?: InviteRole;
  readonly createdBy?: string;
  readonly expiresAt?: string;
  readonly expired?: boolean;
  readonly token?: string;
}

export type FakeAgentRecord = AgentDetailResponse & { readonly workspaceId: string };

/** `state` is worked out from the dates when the key is read, as in the API. */
export type FakeAgentKeyRecord = Omit<AgentKeyResponse, "state"> & {
  readonly workspaceId: string;
};

export type SeedAgentOptions = Partial<AgentDetailResponse>;

export type SeedAgentKeyOptions = Partial<Omit<AgentKeyResponse, "state" | "agentId">>;

export interface IRecordedRequest {
  readonly method: string;
  readonly path: string;
  /** The query string with its `?`, or empty. */
  readonly search: string;
  readonly credentials: RequestCredentials | undefined;
  readonly authorization: string | null;
  readonly contentType: string | null;
  readonly idempotencyKey: string | null;
  readonly body: unknown;
  readonly windowHash: string | null;
}

export interface IFakeInboxMessage {
  readonly email: string;
  readonly token: string;
  readonly link: string;
}

export interface IFakeApiServerOptions {
  readonly baseUrl?: string;
  readonly delayMs?: number;
}

interface IActiveSession {
  readonly userId: string;
  readonly accessToken: string;
  readonly refreshToken: string;
  expiredAccess: boolean;
}

interface INextFailure {
  readonly status: number;
  readonly code: ErrorCode;
  readonly requestId: string;
  readonly retryAfterSeconds?: number;
  readonly details?: readonly ErrorDetail[];
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function readHeader(headers: HeadersInit | undefined, name: string): string | null {
  if (headers === undefined) {
    return null;
  }
  return new Headers(headers).get(name);
}

function parseJsonBody(body: BodyInit | null | undefined): unknown {
  if (typeof body !== "string" || body.length === 0) {
    return undefined;
  }
  return JSON.parse(body) as unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const WORKSPACE_ID_PATTERN = /^ws_[0-9a-f-]{36}$/;
const MEMBER_ID_PATTERN = /^mem_[0-9a-f-]{36}$/;
const INVITE_ID_PATTERN = /^inv_[0-9a-f-]{36}$/;
const SLUG_PATTERN = /^[a-z0-9-]{3,40}$/;
const AGENT_NAME_PATTERN = /^[a-z0-9-]{2,50}$/;
const AGENT_ENVIRONMENTS: readonly AgentEnvironment[] = ["production", "staging", "development"];
const AGENT_STATUSES: readonly AgentStatus[] = ["active", "paused"];
const AGENT_KEY_MODES: readonly AgentKeyMode[] = ["live", "test"];
const KEY_REVOKE_REASONS: readonly KeyRevokeReason[] = [
  "rotated",
  "compromised",
  "unused",
  "other",
];
const KEY_PREFIX_LENGTH = 12;
const MAX_ACTIVE_KEYS = 2;
const MAX_KEY_LIFETIME_MS = 365 * 24 * 60 * 60 * 1000;

type AgentLimits = Pick<
  AgentResponse,
  | "dailyBudgetMicros"
  | "sessionBudgetMicros"
  | "maxIdenticalCalls"
  | "loopWindowSeconds"
  | "maxCallsPerMinute"
  | "maxCallsPerDay"
>;

const DEFAULT_AGENT_LIMITS: AgentLimits = {
  dailyBudgetMicros: null,
  sessionBudgetMicros: null,
  maxIdenticalCalls: 3,
  loopWindowSeconds: 120,
  maxCallsPerMinute: 600,
  maxCallsPerDay: null,
};

const AGENT_LIMIT_RANGES: Readonly<
  Record<
    keyof AgentLimits,
    { readonly min: number; readonly max: number; readonly nullable: boolean }
  >
> = {
  dailyBudgetMicros: { min: 0, max: Number.MAX_SAFE_INTEGER, nullable: true },
  sessionBudgetMicros: { min: 0, max: Number.MAX_SAFE_INTEGER, nullable: true },
  maxIdenticalCalls: { min: 2, max: 20, nullable: false },
  loopWindowSeconds: { min: 10, max: 3600, nullable: false },
  maxCallsPerMinute: { min: 1, max: 100_000, nullable: false },
  maxCallsPerDay: { min: 1, max: 10_000_000, nullable: true },
};

const AGENT_SETTING_FIELDS: readonly string[] = [
  "description",
  "environment",
  ...Object.keys(AGENT_LIMIT_RANGES),
];
const WORKSPACE_ROLES: readonly WorkspaceRole[] = ["owner", "admin", "approver", "viewer"];
const INVITE_ROLES: readonly InviteRole[] = ["admin", "approver", "viewer"];
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function isWorkspaceRole(value: unknown): value is WorkspaceRole {
  return typeof value === "string" && WORKSPACE_ROLES.some((role) => role === value);
}

function isInviteRole(value: unknown): value is InviteRole {
  return typeof value === "string" && INVITE_ROLES.some((role) => role === value);
}

function isOneOf<TValue extends string>(
  values: readonly TValue[],
  value: unknown,
): value is TValue {
  return values.some((allowed) => allowed === value);
}

function unknownFieldDetails(
  body: Record<string, unknown>,
  allowed: readonly string[],
): ErrorDetail[] {
  return Object.keys(body)
    .filter((field) => !allowed.includes(field))
    .map((field) => ({ field, rule: "whitelistValidation" }));
}

function agentSettingDetails(body: Record<string, unknown>): ErrorDetail[] {
  const details: ErrorDetail[] = [];
  const { description, environment } = body;
  if (description !== undefined) {
    if (typeof description !== "string") {
      details.push({ field: "description", rule: "isString" });
    } else if (Array.from(description.trim()).length > 500) {
      details.push({ field: "description", rule: "length" });
    }
  }
  if (environment !== undefined && !isOneOf(AGENT_ENVIRONMENTS, environment)) {
    details.push({ field: "environment", rule: "isIn" });
  }
  for (const [field, range] of Object.entries(AGENT_LIMIT_RANGES)) {
    const value = body[field];
    if (value === undefined || (value === null && range.nullable)) {
      continue;
    }
    if (typeof value !== "number" || !Number.isInteger(value)) {
      details.push({ field, rule: "isInt" });
    } else if (value < range.min || value > range.max) {
      details.push({ field, rule: "range" });
    }
  }
  return details;
}

function agentSettingsFrom(
  body: Record<string, unknown>,
): Partial<AgentLimits & Pick<AgentResponse, "description" | "environment">> {
  const settings = Object.fromEntries(
    AGENT_SETTING_FIELDS.filter((field) => body[field] !== undefined).map((field) => [
      field,
      body[field],
    ]),
  );
  if (typeof settings["description"] === "string") {
    settings["description"] = settings["description"].trim();
  }
  return settings;
}

function toAgentResponse(agent: FakeAgentRecord): AgentResponse {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description,
    environment: agent.environment,
    status: agent.status,
    dailyBudgetMicros: agent.dailyBudgetMicros,
    sessionBudgetMicros: agent.sessionBudgetMicros,
    maxIdenticalCalls: agent.maxIdenticalCalls,
    loopWindowSeconds: agent.loopWindowSeconds,
    maxCallsPerMinute: agent.maxCallsPerMinute,
    maxCallsPerDay: agent.maxCallsPerDay,
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
    archivedAt: agent.archivedAt,
    version: agent.version,
  };
}

function toAgentKeyResponse(key: FakeAgentKeyRecord): AgentKeyResponse {
  return {
    id: key.id,
    agentId: key.agentId,
    keyPrefix: key.keyPrefix,
    mode: key.mode,
    createdAt: key.createdAt,
    expiresAt: key.expiresAt,
    lastUsedAt: key.lastUsedAt,
    revokedAt: key.revokedAt,
    revokeReason: key.revokeReason,
    state: agentKeyState(key),
  };
}

function agentKeyState(key: FakeAgentKeyRecord): AgentKeyResponse["state"] {
  if (key.revokedAt !== null) {
    return "revoked";
  }
  return key.expiresAt !== null && Date.now() >= Date.parse(key.expiresAt) ? "expired" : "active";
}

function randomKeyPart(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function parsePageParam(
  raw: string | null,
  defaultValue: number,
  min: number,
  max: number,
): number | null {
  if (raw === null) {
    return defaultValue;
  }
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const value = Number(raw);
  if (value < min || value > max) {
    return null;
  }
  return value;
}

export class FakeApiServer {
  readonly #baseUrl: string;
  readonly #delayMs: number;
  readonly #usersByEmail = new Map<string, IFakeUserRecord>();
  readonly #usersById = new Map<string, IFakeUserRecord>();
  readonly #signUpTokens = new Map<string, { email: string; used: boolean }>();
  readonly #resetTokens = new Map<string, { email: string; used: boolean }>();
  readonly #workspacesById = new Map<string, IFakeWorkspaceRecord>();
  readonly #membersByWorkspace = new Map<string, IFakeMemberRecord[]>();
  readonly #invitesByWorkspace = new Map<string, IFakeInviteRecord[]>();
  readonly #agents: FakeAgentRecord[] = [];
  readonly #agentKeys: FakeAgentKeyRecord[] = [];
  readonly #issuedAgentKeys: string[] = [];
  readonly #upstreams: FakeUpstreamRecord[] = [];
  readonly #tools: IFakeToolRecord[] = [];
  readonly #policyVersions: IFakePolicyVersionRecord[] = [];
  #ruleTemplates: RuleTemplateResponse[] = [...DEFAULT_RULE_TEMPLATES];
  readonly #servedTools = new Map<string, readonly ToolDefinition[]>();
  readonly #syncFailures = new Map<string, IFakeSyncFailure>();
  #nextPolicyValidation: FakeValidationOutcome | null = null;
  #nextPolicyCreateFailure: IFakePolicyFailure | null = null;
  #nextPolicySaveFailure: IFakePolicyFailure | null = null;
  #nextPolicyPublishFailure: IFakePolicyFailure | null = null;
  #nextRuleTemplatesFailure: IFakePolicyFailure | null = null;
  readonly #idempotencyResponses = new Map<string, { status: number; body: unknown }>();
  readonly #inbox: IFakeInboxMessage[] = [];
  readonly #usedRefreshTokens = new Set<string>();
  readonly #validAccessTokens = new Set<string>();
  readonly #lockedEmails = new Map<string, number>();
  readonly #requests: IRecordedRequest[] = [];

  #activeSession: IActiveSession | null = null;
  #cookieRefreshToken: string | null = null;
  #unreachable = false;
  #rateLimitSeconds: number | null = null;
  #nextFailure: INextFailure | null = null;
  #sequence = 0;

  constructor(options: IFakeApiServerOptions = {}) {
    this.#baseUrl = options.baseUrl ?? "http://localhost:3000";
    this.#delayMs = options.delayMs ?? 10;
  }

  get requests(): readonly IRecordedRequest[] {
    return this.#requests;
  }

  get inbox(): readonly IFakeInboxMessage[] {
    return this.#inbox;
  }

  /** Every full agent key this server has answered with, oldest first. */
  get issuedAgentKeys(): readonly string[] {
    return this.#issuedAgentKeys;
  }

  requestCount(method: string, path: string): number {
    return this.#requests.filter((req) => req.method === method && req.path === path).length;
  }

  setUnreachable(unreachable: boolean): void {
    this.#unreachable = unreachable;
  }

  rateLimitNext(retryAfterSeconds: number): void {
    this.#rateLimitSeconds = retryAfterSeconds;
  }

  lockAccount(email: string, retryAfterSeconds: number): void {
    this.#lockedEmails.set(email.toLowerCase(), retryAfterSeconds);
  }

  failNextWith(
    status: number,
    code: ErrorCode,
    requestId = "req-fake-error",
    retryAfterSeconds?: number,
    details?: readonly ErrorDetail[],
  ): void {
    this.#nextFailure = {
      status,
      code,
      requestId,
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      ...(details !== undefined ? { details } : {}),
    };
  }

  seedUser(options: ISeedUserOptions): IFakeUserRecord {
    const normalizedEmail = options.email.toLowerCase();
    const record: IFakeUserRecord = {
      id: options.id ?? `usr_${this.#nextSeq()}`,
      email: options.email,
      display_name: options.display_name ?? "Ada Lovelace",
      password: options.password ?? "correct-horse-battery-staple",
      email_verified_at: "2026-12-10T00:00:00.000Z",
      workspaces: options.workspaces ?? [],
    };
    this.#usersByEmail.set(normalizedEmail, record);
    this.#usersById.set(record.id, record);
    for (const ws of record.workspaces) {
      if (!this.#workspacesById.has(ws.id)) {
        this.seedWorkspace({ id: ws.id, slug: ws.slug, name: ws.name });
      }
      this.seedMember(ws.id, record, ws.role);
    }
    return record;
  }

  seedWorkspace(options: ISeedWorkspaceOptions): IFakeWorkspaceRecord {
    const record: IFakeWorkspaceRecord = {
      id: options.id ?? `ws_${crypto.randomUUID()}`,
      slug: options.slug,
      name: options.name,
      status: options.status ?? "active",
      timeZone: options.timeZone ?? "UTC",
      auditRetentionClass: "30d",
      configVersion: 1,
      createdAt: "2026-12-10T00:00:00.000Z",
      dailyBudgetMicros: null,
      failModeReadTools: "closed",
      failModeWriteTools: "closed",
      restoreLlmReplies: false,
      version: 1,
    };
    this.#workspacesById.set(record.id, record);
    if (!this.#membersByWorkspace.has(record.id)) {
      this.#membersByWorkspace.set(record.id, []);
    }
    if (!this.#invitesByWorkspace.has(record.id)) {
      this.#invitesByWorkspace.set(record.id, []);
    }
    if (options.owner !== undefined) {
      this.seedMember(record.id, options.owner, "owner");
    }
    return record;
  }

  seedMember(
    workspaceId: string,
    user: IFakeUserRecord,
    role: WorkspaceRole,
    options: ISeedMemberOptions = {},
  ): IFakeMemberRecord {
    const members = this.#membersByWorkspace.get(workspaceId) ?? [];
    const existing = members.find((m) => m.userId === user.id);
    if (existing !== undefined) {
      existing.role = role;
      return existing;
    }
    const member: IFakeMemberRecord = {
      id: options.id ?? `mem_${crypto.randomUUID()}`,
      workspaceId,
      userId: user.id,
      email: user.email,
      displayName: user.display_name,
      role,
      version: options.version ?? 1,
      joinedAt:
        options.joinedAt ?? new Date(Date.UTC(2026, 11, 10, 0, members.length)).toISOString(),
      invitedBy: options.invitedBy ?? null,
    };
    members.push(member);
    this.#membersByWorkspace.set(workspaceId, members);
    return member;
  }

  removeMember(workspaceId: string, memberId: string): void {
    const members = this.#membersByWorkspace.get(workspaceId) ?? [];
    this.#membersByWorkspace.set(
      workspaceId,
      members.filter((m) => m.id !== memberId),
    );
  }

  seedInvite(workspaceId: string, options: ISeedInviteOptions): IFakeInviteRecord {
    const invites = this.#invitesByWorkspace.get(workspaceId) ?? [];
    const now = Date.now();
    const token = options.token ?? `invtok_${this.#nextSeq()}`;
    const invite: IFakeInviteRecord = {
      id: options.id ?? `inv_${crypto.randomUUID()}`,
      workspaceId,
      email: options.email.trim().toLowerCase(),
      role: options.role ?? "viewer",
      token,
      createdAt: new Date(now).toISOString(),
      createdBy: options.createdBy ?? `usr_${this.#nextSeq()}`,
      expiresAt: options.expiresAt ?? new Date(now + SEVEN_DAYS_MS).toISOString(),
      expired: options.expired ?? false,
      accepted: false,
      cancelled: false,
    };
    invites.push(invite);
    this.#invitesByWorkspace.set(workspaceId, invites);
    return invite;
  }

  expireInvite(inviteId: string): void {
    for (const invites of this.#invitesByWorkspace.values()) {
      const invite = invites.find((inv) => inv.id === inviteId);
      if (invite !== undefined) {
        invite.expired = true;
        return;
      }
    }
  }

  /** Returns the stored record: changing it is a change made by somebody else. */
  seedAgent(workspaceId: string, options: SeedAgentOptions = {}): FakeAgentRecord {
    const createdAt = new Date(Date.UTC(2026, 11, 10, 0, 0, this.#agents.length)).toISOString();
    const agent: FakeAgentRecord = {
      id: `agt_${crypto.randomUUID()}`,
      name: `agent-${this.#nextSeq()}`,
      description: "",
      environment: "production",
      status: "active",
      ...DEFAULT_AGENT_LIMITS,
      grants: [],
      createdAt,
      updatedAt: createdAt,
      archivedAt: null,
      version: 1,
      ...options,
      workspaceId,
    };
    this.#agents.push(agent);
    return agent;
  }

  /** Gives the agent this access to the upstream, as a saved grant would. */
  seedGrant(
    agent: FakeAgentRecord,
    upstream: FakeUpstreamRecord,
    settings: Partial<GrantSettings> = {},
  ): GrantResponse {
    const now = new Date().toISOString();
    const previous = agent.grants.find((grant) => grant.upstreamId === upstream.id);
    const grant: GrantResponse = {
      upstreamId: upstream.id,
      upstreamName: upstream.name,
      toolScope: "all",
      allowedToolNames: [],
      allowedModels: [],
      maxOutputTokens: null,
      ...settings,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    };
    this.removeGrant(agent, upstream.id);
    agent.grants = [...agent.grants, grant];
    upstream.grantedAgents = [
      ...upstream.grantedAgents,
      { agentId: agent.id, agentName: agent.name },
    ];
    return grant;
  }

  removeGrant(agent: FakeAgentRecord, upstreamId: string): void {
    agent.grants = agent.grants.filter((grant) => grant.upstreamId !== upstreamId);
    const upstream = this.#findUpstream(agent.workspaceId, upstreamId);
    if (upstream !== undefined) {
      upstream.grantedAgents = upstream.grantedAgents.filter(({ agentId }) => agentId !== agent.id);
    }
  }

  /** Returns the stored record: changing it is a change made by somebody else. */
  seedAgentKey(agent: FakeAgentRecord, options: SeedAgentKeyOptions = {}): FakeAgentKeyRecord {
    const mode = options.mode ?? "live";
    const key: FakeAgentKeyRecord = {
      id: `key_${crypto.randomUUID()}`,
      keyPrefix: `vf_${mode}_${randomKeyPart()}`.slice(0, KEY_PREFIX_LENGTH),
      mode,
      createdAt: new Date(Date.UTC(2026, 11, 11, 0, 0, this.#agentKeys.length)).toISOString(),
      expiresAt: null,
      lastUsedAt: null,
      revokedAt: null,
      revokeReason: null,
      ...options,
      agentId: agent.id,
      workspaceId: agent.workspaceId,
    };
    this.#agentKeys.push(key);
    return key;
  }

  /** Returns the stored record: changing it is a change made by somebody else. */
  seedUpstream(workspaceId: string, options: SeedUpstreamOptions = {}): FakeUpstreamRecord {
    const createdAt = new Date(Date.UTC(2026, 10, 1, 9, 0, this.#upstreams.length)).toISOString();
    const upstream = newUpstreamRecord(workspaceId, createdAt, options);
    this.#upstreams.push(upstream);
    return upstream;
  }

  /** Returns the stored record: changing it is a change made by somebody else. */
  seedTool(workspaceId: string, options: ISeedToolOptions): IFakeToolRecord {
    const createdAt = new Date(Date.UTC(2026, 10, 1, 10, 0, this.#tools.length)).toISOString();
    const tool = newToolRecord(workspaceId, createdAt, options);
    this.#tools.push(tool);
    return tool;
  }

  /** What the upstream's server lists at the next sync. */
  serveTools(upstreamId: string, definitions: readonly ToolDefinition[]): void {
    this.#servedTools.set(upstreamId, definitions);
  }

  /** Every sync of this upstream fails like this, until it is called again with null. */
  failSync(upstreamId: string, failure: IFakeSyncFailure | null): void {
    if (failure === null) {
      this.#syncFailures.delete(upstreamId);
    } else {
      this.#syncFailures.set(upstreamId, failure);
    }
  }

  seedPolicyVersion(options: ISeedPolicyVersionOptions): IFakePolicyVersionRecord {
    const existingInWorkspace = this.#policyVersions.filter(
      (record) => record.workspaceId === options.workspaceId,
    );
    const nextVersionNo =
      options.versionNo ??
      existingInWorkspace.reduce((max, record) => Math.max(max, record.versionNo), 0) + 1;
    const status = options.status ?? "published";
    const now = new Date(
      Date.UTC(2026, 10, 1, 11, 0, this.#policyVersions.length),
    ).toISOString();
    const record: IFakePolicyVersionRecord = {
      id: `pol_00000000-0000-4000-8000-${String(this.#policyVersions.length + 1).padStart(12, "0")}`,
      workspaceId: options.workspaceId,
      versionNo: nextVersionNo,
      status,
      version: options.version ?? 1,
      basedOnVersionNo: options.basedOnVersionNo ?? null,
      changeNote: options.changeNote ?? (status === "published" ? "Seeded policy" : null),
      validatedAt: options.validatedAt ?? (status === "published" ? now : null),
      publishedAt: options.publishedAt ?? (status === "published" ? now : null),
      publishedBy: options.publishedBy ?? null,
      createdAt: options.createdAt ?? now,
      updatedAt: options.updatedAt ?? now,
      rules: (options.rules ?? []).map(toPolicyRuleResponse),
    };
    this.#policyVersions.push(record);
    return record;
  }

  setRuleTemplates(templates: readonly RuleTemplateResponse[]): void {
    this.#ruleTemplates = [...templates];
  }

  setNextPolicyValidation(outcome: FakeValidationOutcome | null): void {
    this.#nextPolicyValidation = outcome;
  }

  setNextPolicyCreateFailure(failure: IFakePolicyFailure | null): void {
    this.#nextPolicyCreateFailure = failure;
  }

  setNextPolicySaveFailure(failure: IFakePolicyFailure | null): void {
    this.#nextPolicySaveFailure = failure;
  }

  setNextPolicyPublishFailure(failure: IFakePolicyFailure | null): void {
    this.#nextPolicyPublishFailure = failure;
  }

  setNextRuleTemplatesFailure(failure: IFakePolicyFailure | null): void {
    this.#nextRuleTemplatesFailure = failure;
  }

  getWorkspace(workspaceId: string): IFakeWorkspaceRecord | undefined {
    return this.#workspacesById.get(workspaceId);
  }

  seedSession(user: IFakeUserRecord): { accessToken: string; refreshToken: string } {
    const accessToken = `at_${this.#nextSeq()}`;
    const refreshToken = `rt_${this.#nextSeq()}`;
    this.#activeSession = {
      userId: user.id,
      accessToken,
      refreshToken,
      expiredAccess: false,
    };
    this.#validAccessTokens.add(accessToken);
    this.#cookieRefreshToken = refreshToken;
    return { accessToken, refreshToken };
  }

  expireActiveAccessToken(): void {
    if (this.#activeSession !== null) {
      this.#activeSession.expiredAccess = true;
    }
  }

  clearRefreshCookie(): void {
    this.#cookieRefreshToken = null;
  }

  readonly fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const requestInput = input instanceof Request ? input : null;
    const rawUrl =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(rawUrl);
    const method = (init.method ?? requestInput?.method ?? "GET").toUpperCase();
    const headers = init.headers ?? requestInput?.headers;
    const credentials = init.credentials ?? requestInput?.credentials;
    const contentType = readHeader(headers, "Content-Type");
    const authorization = readHeader(headers, "Authorization");
    const idempotencyKey = readHeader(headers, "Idempotency-Key");
    const sentCookieRefreshToken = this.#cookieRefreshToken;

    let body: BodyInit | null | undefined = init.body;
    if (body === undefined && requestInput !== null && method !== "GET" && method !== "HEAD") {
      const text = await requestInput.text();
      body = text.length > 0 ? text : undefined;
    }

    const normalizedInit: RequestInit = {
      ...init,
      method,
      ...(headers !== undefined ? { headers } : {}),
      ...(credentials !== undefined ? { credentials } : {}),
      ...(body !== undefined ? { body } : {}),
    };

    let parsedBody: unknown = undefined;
    if (typeof body === "string" && body.length > 0) {
      try {
        parsedBody = JSON.parse(body) as unknown;
      } catch {
        parsedBody = body;
      }
    }

    this.#requests.push({
      method,
      path: url.pathname,
      search: url.search,
      credentials,
      authorization,
      contentType,
      idempotencyKey,
      body: parsedBody,
      windowHash: typeof window !== "undefined" ? window.location.hash : null,
    });

    await sleep(this.#delayMs);

    if (this.#unreachable || url.origin !== this.#baseUrl) {
      throw new TypeError("Failed to fetch");
    }

    if (this.#nextFailure !== null) {
      const failure = this.#nextFailure;
      this.#nextFailure = null;
      return this.#errorJson(
        failure.status,
        failure.code,
        failure.requestId,
        failure.details ?? [],
        failure.retryAfterSeconds,
      );
    }

    if (method === "POST" && body === undefined && contentType !== null) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }

    if (body !== undefined && body !== null) {
      if (contentType === null || !contentType.toLowerCase().includes("application/json")) {
        return this.#errorJson(415, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
      }
    }

    if (method === "POST" && url.pathname === "/api/v1/auth/signup/start") {
      return this.#handleStartSignUp(body);
    }
    if (method === "POST" && url.pathname === "/api/v1/auth/signup/complete") {
      return this.#handleCompleteSignUp(body);
    }
    if (method === "POST" && url.pathname === "/api/v1/auth/invite-signup") {
      return this.#handleInviteSignUp(body);
    }
    if (method === "POST" && url.pathname === "/api/v1/auth/password/forgot") {
      return this.#handleForgotPassword(body);
    }
    if (method === "POST" && url.pathname === "/api/v1/auth/password/reset") {
      return this.#handleResetPassword(body);
    }
    if (method === "POST" && url.pathname === "/api/v1/auth/login") {
      return this.#handleLogin(body);
    }
    if (method === "POST" && url.pathname === "/api/v1/auth/refresh") {
      return this.#handleRefresh(normalizedInit, sentCookieRefreshToken);
    }
    if (method === "POST" && url.pathname === "/api/v1/auth/logout") {
      return this.#handleLogout(normalizedInit, sentCookieRefreshToken);
    }
    if (method === "GET" && url.pathname === "/api/v1/me") {
      return this.#handleMe(authorization);
    }
    if (method === "GET" && url.pathname === "/api/v1/me/invites") {
      return this.#handleListMyInvites(authorization, url.searchParams);
    }
    const myInviteAcceptMatch = /^\/api\/v1\/me\/invites\/([^/]+)\/accept$/.exec(url.pathname);
    if (myInviteAcceptMatch !== null && method === "POST") {
      return this.#handleAcceptMyInvite(authorization, myInviteAcceptMatch[1] ?? "");
    }
    if (method === "POST" && url.pathname === "/api/v1/workspaces") {
      return this.#handleCreateWorkspace(authorization, idempotencyKey, body);
    }
    if (method === "POST" && url.pathname === "/api/v1/invites/preview") {
      return this.#handlePreviewInvite(body);
    }
    if (method === "POST" && url.pathname === "/api/v1/invites/accept") {
      return this.#handleAcceptInvite(authorization, body);
    }

    const wsMatch = /^\/api\/v1\/workspaces\/([^/]+)$/.exec(url.pathname);
    if (wsMatch !== null && method === "GET") {
      return this.#handleGetWorkspace(authorization, wsMatch[1] ?? "");
    }

    const membersMatch = /^\/api\/v1\/workspaces\/([^/]+)\/members$/.exec(url.pathname);
    if (membersMatch !== null && method === "GET") {
      return this.#handleListMembers(authorization, membersMatch[1] ?? "", url.searchParams);
    }

    const memberMatch = /^\/api\/v1\/workspaces\/([^/]+)\/members\/([^/]+)$/.exec(url.pathname);
    if (memberMatch !== null) {
      const workspaceId = memberMatch[1] ?? "";
      const memberId = memberMatch[2] ?? "";
      if (method === "PATCH") {
        return this.#handleChangeMemberRole(authorization, workspaceId, memberId, body);
      }
      if (method === "DELETE") {
        return this.#handleRemoveMember(authorization, workspaceId, memberId);
      }
    }

    const invitesMatch = /^\/api\/v1\/workspaces\/([^/]+)\/invites$/.exec(url.pathname);
    if (invitesMatch !== null) {
      const workspaceId = invitesMatch[1] ?? "";
      if (method === "GET") {
        return this.#handleListInvites(authorization, workspaceId, url.searchParams);
      }
      if (method === "POST") {
        return this.#handleCreateInvite(authorization, workspaceId, idempotencyKey, body);
      }
    }

    const inviteMatch = /^\/api\/v1\/workspaces\/([^/]+)\/invites\/([^/]+)$/.exec(url.pathname);
    if (inviteMatch !== null && method === "DELETE") {
      return this.#handleCancelInvite(authorization, inviteMatch[1] ?? "", inviteMatch[2] ?? "");
    }

    const agentsMatch = /^\/api\/v1\/workspaces\/([^/]+)\/agents$/.exec(url.pathname);
    if (agentsMatch !== null) {
      const workspaceId = agentsMatch[1] ?? "";
      if (method === "GET") {
        return this.#handleListAgents(authorization, workspaceId, url.searchParams);
      }
      if (method === "POST") {
        return this.#handleCreateAgent(authorization, workspaceId, body);
      }
    }

    const agentMatch = /^\/api\/v1\/workspaces\/([^/]+)\/agents\/([^/]+)$/.exec(url.pathname);
    if (agentMatch !== null) {
      const workspaceId = agentMatch[1] ?? "";
      const agentId = agentMatch[2] ?? "";
      if (method === "GET") {
        return this.#handleGetAgent(authorization, workspaceId, agentId);
      }
      if (method === "PATCH") {
        return this.#handleUpdateAgent(authorization, workspaceId, agentId, body);
      }
      if (method === "DELETE") {
        return this.#handleArchiveAgent(authorization, workspaceId, agentId);
      }
    }

    const grantMatch = /^\/api\/v1\/workspaces\/([^/]+)\/agents\/([^/]+)\/grants\/(up_[^/]+)$/.exec(
      url.pathname,
    );
    if (grantMatch !== null) {
      const workspaceId = grantMatch[1] ?? "";
      const agentId = grantMatch[2] ?? "";
      const upstreamId = grantMatch[3] ?? "";
      if (method === "PUT") {
        return this.#handleSetGrant(authorization, workspaceId, agentId, upstreamId, body);
      }
      if (method === "DELETE") {
        return this.#handleRemoveGrant(authorization, workspaceId, agentId, upstreamId);
      }
    }

    const agentKeysMatch = /^\/api\/v1\/workspaces\/([^/]+)\/agents\/([^/]+)\/keys$/.exec(
      url.pathname,
    );
    if (agentKeysMatch !== null) {
      const workspaceId = agentKeysMatch[1] ?? "";
      const agentId = agentKeysMatch[2] ?? "";
      if (method === "GET") {
        return this.#handleListAgentKeys(authorization, workspaceId, agentId, url.searchParams);
      }
      if (method === "POST") {
        return this.#handleCreateAgentKey(authorization, workspaceId, agentId, body);
      }
    }

    const revokeKeyMatch = /^\/api\/v1\/workspaces\/([^/]+)\/keys\/([^/]+)\/revoke$/.exec(
      url.pathname,
    );
    if (revokeKeyMatch !== null && method === "POST") {
      return this.#handleRevokeAgentKey(
        authorization,
        revokeKeyMatch[1] ?? "",
        revokeKeyMatch[2] ?? "",
        body,
      );
    }

    const upstreamsMatch = /^\/api\/v1\/workspaces\/([^/]+)\/upstreams$/.exec(url.pathname);
    if (upstreamsMatch !== null) {
      const workspaceId = upstreamsMatch[1] ?? "";
      if (method === "GET") {
        return this.#handleListUpstreams(authorization, workspaceId, url.searchParams);
      }
      if (method === "POST") {
        return this.#handleAddUpstream(authorization, workspaceId, body);
      }
    }

    const testMatch = /^\/api\/v1\/workspaces\/([^/]+)\/upstreams\/test$/.exec(url.pathname);
    if (testMatch !== null && method === "POST") {
      return this.#handleTestConnection(authorization, testMatch[1] ?? "", body);
    }

    const upstreamMatch = /^\/api\/v1\/workspaces\/([^/]+)\/upstreams\/(up_[^/]+)$/.exec(
      url.pathname,
    );
    if (upstreamMatch !== null) {
      const workspaceId = upstreamMatch[1] ?? "";
      const upstreamId = upstreamMatch[2] ?? "";
      if (method === "GET") {
        return this.#handleGetUpstream(authorization, workspaceId, upstreamId);
      }
      if (method === "PATCH") {
        return this.#handleUpdateUpstream(authorization, workspaceId, upstreamId, body);
      }
      if (method === "DELETE") {
        return this.#handleArchiveUpstream(authorization, workspaceId, upstreamId);
      }
    }

    const rotateMatch = /^\/api\/v1\/workspaces\/([^/]+)\/upstreams\/(up_[^/]+)\/credentials$/.exec(
      url.pathname,
    );
    if (rotateMatch !== null && method === "POST") {
      return this.#handleRotateCredential(
        authorization,
        rotateMatch[1] ?? "",
        rotateMatch[2] ?? "",
        body,
      );
    }

    const syncMatch = /^\/api\/v1\/workspaces\/([^/]+)\/upstreams\/(up_[^/]+)\/sync-tools$/.exec(
      url.pathname,
    );
    if (syncMatch !== null && method === "POST") {
      return this.#handleSyncTools(authorization, syncMatch[1] ?? "", syncMatch[2] ?? "");
    }

    const toolsMatch = /^\/api\/v1\/workspaces\/([^/]+)\/tools$/.exec(url.pathname);
    if (toolsMatch !== null && method === "GET") {
      return this.#handleListTools(authorization, toolsMatch[1] ?? "", url.searchParams);
    }

    const toolMatch = /^\/api\/v1\/workspaces\/([^/]+)\/tools\/([^/]+)$/.exec(url.pathname);
    if (toolMatch !== null) {
      const workspaceId = toolMatch[1] ?? "";
      const toolId = toolMatch[2] ?? "";
      if (method === "GET") {
        return this.#handleGetTool(authorization, workspaceId, toolId);
      }
      if (method === "PATCH") {
        return this.#handleUpdateTool(authorization, workspaceId, toolId, body);
      }
    }

    const fingerprintsMatch = /^\/api\/v1\/workspaces\/([^/]+)\/tools\/([^/]+)\/fingerprints$/.exec(
      url.pathname,
    );
    if (fingerprintsMatch !== null && method === "GET") {
      return this.#handleListFingerprints(
        authorization,
        fingerprintsMatch[1] ?? "",
        fingerprintsMatch[2] ?? "",
        url.searchParams,
      );
    }

    const reviewMatch =
      /^\/api\/v1\/workspaces\/([^/]+)\/tools\/([^/]+)\/fingerprints\/([^/]+)\/(approve|reject)$/.exec(
        url.pathname,
      );
    if (reviewMatch !== null && method === "POST") {
      return this.#handleReviewFingerprint(
        authorization,
        reviewMatch[1] ?? "",
        reviewMatch[2] ?? "",
        reviewMatch[3] ?? "",
        reviewMatch[4] === "approve" ? approveFingerprint : rejectFingerprint,
      );
    }

    if (url.pathname === "/api/v1/rule-templates" && method === "GET") {
      return this.#handleListRuleTemplates(authorization, url.searchParams);
    }

    const activePolicyMatch = /^\/api\/v1\/workspaces\/([^/]+)\/policies\/active$/.exec(
      url.pathname,
    );
    if (activePolicyMatch !== null && method === "GET") {
      return this.#handleGetActivePolicy(authorization, activePolicyMatch[1] ?? "");
    }

    const draftPolicyMatch = /^\/api\/v1\/workspaces\/([^/]+)\/policies\/draft$/.exec(
      url.pathname,
    );
    if (draftPolicyMatch !== null) {
      const workspaceId = draftPolicyMatch[1] ?? "";
      if (method === "GET") {
        return this.#handleGetDraftPolicy(authorization, workspaceId);
      }
      if (method === "POST") {
        return this.#handleCreateDraftPolicy(authorization, workspaceId, body);
      }
      if (method === "PUT") {
        return this.#handleUpdateDraftPolicy(authorization, workspaceId, body);
      }
      if (method === "DELETE") {
        return this.#handleDiscardDraftPolicy(authorization, workspaceId);
      }
    }

    const validateDraftMatch = /^\/api\/v1\/workspaces\/([^/]+)\/policies\/draft\/validate$/.exec(
      url.pathname,
    );
    if (validateDraftMatch !== null && method === "POST") {
      return this.#handleValidateDraftPolicy(authorization, validateDraftMatch[1] ?? "");
    }

    const publishDraftMatch = /^\/api\/v1\/workspaces\/([^/]+)\/policies\/draft\/publish$/.exec(
      url.pathname,
    );
    if (publishDraftMatch !== null && method === "POST") {
      return this.#handlePublishDraftPolicy(authorization, publishDraftMatch[1] ?? "", body);
    }

    const versionsMatch = /^\/api\/v1\/workspaces\/([^/]+)\/policies\/versions$/.exec(
      url.pathname,
    );
    if (versionsMatch !== null && method === "GET") {
      return this.#handleListPolicyVersions(
        authorization,
        versionsMatch[1] ?? "",
        url.searchParams,
      );
    }

    const versionMatch = /^\/api\/v1\/workspaces\/([^/]+)\/policies\/versions\/([^/]+)$/.exec(
      url.pathname,
    );
    if (versionMatch !== null && method === "GET") {
      return this.#handleGetPolicyVersion(
        authorization,
        versionMatch[1] ?? "",
        versionMatch[2] ?? "",
      );
    }

    return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
  };

  #handleStartSignUp(body: BodyInit | null | undefined): Response {
    if (this.#rateLimitSeconds !== null) {
      const retryAfter = this.#rateLimitSeconds;
      this.#rateLimitSeconds = null;
      return this.#errorJson(429, "VF_RATE_LIMITED", `req_${this.#nextSeq()}`, [], retryAfter);
    }

    const parsed = parseJsonBody(body);
    if (
      !isRecord(parsed) ||
      typeof parsed["email"] !== "string" ||
      !parsed["email"].includes("@")
    ) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, [
        { field: "email", rule: "email" },
      ]);
    }

    const payload: StartSignUpRequest = { email: parsed["email"].trim().toLowerCase() };
    const token = `su_${this.#nextSeq()}`;
    this.#signUpTokens.set(token, { email: payload.email, used: false });
    this.#inbox.push({
      email: payload.email,
      token,
      link: `/signup/complete#token=${token}`,
    });

    const envelope: MessageResponse = {
      statusCode: 202,
      message: "Accepted",
    };
    return this.#json(202, envelope);
  }

  #handleCompleteSignUp(body: BodyInit | null | undefined): Response {
    const parsed = parseJsonBody(body);
    if (
      !isRecord(parsed) ||
      typeof parsed["token"] !== "string" ||
      typeof parsed["password"] !== "string" ||
      typeof parsed["displayName"] !== "string"
    ) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }

    const payload: CompleteSignUpRequest = {
      token: parsed["token"],
      password: parsed["password"],
      displayName: parsed["displayName"],
    };

    const tokenEntry = this.#signUpTokens.get(payload.token);
    if (tokenEntry === undefined || tokenEntry.used) {
      return this.#errorJson(400, "VF_TOKEN_INVALID", `req_${this.#nextSeq()}`);
    }

    const details: ErrorDetail[] = [];
    if (payload.displayName.trim().length === 0 || payload.displayName.length > 100) {
      details.push({ field: "displayName", rule: "length" });
    }
    if (payload.password.length < 12 || payload.password.length > 128) {
      details.push({ field: "password", rule: "minLength" });
    }
    if (details.length > 0) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, details);
    }

    if (this.#usersByEmail.has(tokenEntry.email)) {
      tokenEntry.used = true;
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }

    tokenEntry.used = true;
    const user = this.seedUser({
      email: tokenEntry.email,
      display_name: payload.displayName.trim(),
      password: payload.password,
    });
    const session = this.#issueSession(user);
    const envelope: SessionResponseEnvelope = {
      statusCode: 201,
      message: "Created",
      data: session,
    };
    return this.#json(201, envelope);
  }

  #handleForgotPassword(body: BodyInit | null | undefined): Response {
    if (this.#rateLimitSeconds !== null) {
      const retryAfter = this.#rateLimitSeconds;
      this.#rateLimitSeconds = null;
      return this.#errorJson(429, "VF_RATE_LIMITED", `req_${this.#nextSeq()}`, [], retryAfter);
    }

    const parsed = parseJsonBody(body);
    if (
      !isRecord(parsed) ||
      typeof parsed["email"] !== "string" ||
      !parsed["email"].includes("@") ||
      parsed["email"].length > 254
    ) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, [
        { field: "email", rule: "email" },
      ]);
    }

    const email = parsed["email"].trim().toLowerCase();
    if (this.#usersByEmail.has(email)) {
      for (const entry of this.#resetTokens.values()) {
        if (entry.email === email) {
          entry.used = true;
        }
      }
      // 43 characters, like the 32-byte base64url tokens the API issues.
      const token = `rs_${this.#nextSeq()}`.padEnd(43, "x");
      this.#resetTokens.set(token, { email, used: false });
      this.#inbox.push({ email, token, link: `/reset-password#token=${token}` });
    }

    const envelope: MessageResponse = {
      statusCode: 202,
      message: "If an account exists for this email, a reset link is on its way.",
    };
    return this.#json(202, envelope);
  }

  #handleResetPassword(body: BodyInit | null | undefined): Response {
    if (this.#rateLimitSeconds !== null) {
      const retryAfter = this.#rateLimitSeconds;
      this.#rateLimitSeconds = null;
      return this.#errorJson(429, "VF_RATE_LIMITED", `req_${this.#nextSeq()}`, [], retryAfter);
    }

    const parsed = parseJsonBody(body);
    if (
      !isRecord(parsed) ||
      typeof parsed["token"] !== "string" ||
      typeof parsed["password"] !== "string"
    ) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }
    const token = parsed["token"];
    const password = parsed["password"];

    if (password.length < 12 || password.length > 128) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, [
        { field: "password", rule: "length" },
      ]);
    }

    const entry = this.#resetTokens.get(token);
    const user = entry !== undefined ? this.#usersByEmail.get(entry.email) : undefined;
    if (entry === undefined || entry.used || user === undefined) {
      return this.#errorJson(400, "VF_TOKEN_INVALID", `req_${this.#nextSeq()}`);
    }

    entry.used = true;
    user.password = password;
    // As the backend: every session of the user ends, and the refresh cookie is cleared.
    if (this.#activeSession !== null && this.#activeSession.userId === user.id) {
      this.#usedRefreshTokens.add(this.#activeSession.refreshToken);
      this.#activeSession = null;
    }
    this.#cookieRefreshToken = null;

    const envelope: MessageResponse = {
      statusCode: 200,
      message: "Password changed. You were signed out everywhere.",
    };
    return this.#json(200, envelope);
  }

  #handleLogin(body: BodyInit | null | undefined): Response {
    if (this.#rateLimitSeconds !== null) {
      const retryAfter = this.#rateLimitSeconds;
      this.#rateLimitSeconds = null;
      return this.#errorJson(429, "VF_RATE_LIMITED", `req_${this.#nextSeq()}`, [], retryAfter);
    }

    const parsed = parseJsonBody(body);
    if (
      !isRecord(parsed) ||
      typeof parsed["email"] !== "string" ||
      typeof parsed["password"] !== "string"
    ) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }

    const payload: SignInRequest = {
      email: parsed["email"].trim().toLowerCase(),
      password: parsed["password"],
    };

    const lockedSeconds = this.#lockedEmails.get(payload.email);
    if (lockedSeconds !== undefined) {
      return this.#errorJson(423, "VF_ACCOUNT_LOCKED", `req_${this.#nextSeq()}`, [], lockedSeconds);
    }

    const user = this.#usersByEmail.get(payload.email);
    if (user === undefined || user.password !== payload.password) {
      return this.#errorJson(401, "VF_INVALID_CREDENTIALS", `req_${this.#nextSeq()}`);
    }

    const session = this.#issueSession(user);
    const envelope: SessionResponseEnvelope = {
      statusCode: 200,
      message: "OK",
      data: session,
    };
    return this.#json(200, envelope);
  }

  #handleRefresh(init: RequestInit, presentedToken: string | null): Response {
    if (init.body !== undefined && init.body !== null) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }

    if (init.credentials !== "include" || presentedToken === null) {
      return this.#errorJson(401, "VF_UNAUTHENTICATED", `req_${this.#nextSeq()}`);
    }

    if (this.#usedRefreshTokens.has(presentedToken)) {
      this.#activeSession = null;
      this.#validAccessTokens.clear();
      this.#cookieRefreshToken = null;
      return this.#errorJson(401, "VF_REFRESH_REUSED", `req_${this.#nextSeq()}`);
    }

    if (this.#activeSession === null || this.#activeSession.refreshToken !== presentedToken) {
      return this.#errorJson(401, "VF_UNAUTHENTICATED", `req_${this.#nextSeq()}`);
    }

    const user = this.#usersById.get(this.#activeSession.userId);
    if (user === undefined) {
      return this.#errorJson(401, "VF_UNAUTHENTICATED", `req_${this.#nextSeq()}`);
    }

    this.#usedRefreshTokens.add(presentedToken);
    const session = this.#issueSession(user);
    const body: SessionResponseEnvelope = {
      statusCode: 200,
      message: "OK",
      data: session,
    };
    return this.#json(200, body);
  }

  #handleLogout(init: RequestInit, presentedToken: string | null): Response {
    if (init.body !== undefined && init.body !== null) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }

    if (init.credentials !== "include" || presentedToken === null) {
      return this.#errorJson(401, "VF_UNAUTHENTICATED", `req_${this.#nextSeq()}`);
    }

    this.#usedRefreshTokens.add(presentedToken);
    this.#cookieRefreshToken = null;
    this.#activeSession = null;
    this.#validAccessTokens.clear();

    const body: MessageResponse = {
      statusCode: 200,
      message: "Signed out",
    };
    return this.#json(200, body);
  }

  #authenticate(authorization: string | null): IFakeUserRecord | Response {
    if (authorization === null || !authorization.startsWith("Bearer ")) {
      return this.#errorJson(401, "VF_UNAUTHENTICATED", `req_${this.#nextSeq()}`);
    }

    const token = authorization.slice("Bearer ".length);
    if (this.#activeSession === null || !this.#validAccessTokens.has(token)) {
      return this.#errorJson(401, "VF_UNAUTHENTICATED", `req_${this.#nextSeq()}`);
    }

    if (this.#activeSession.expiredAccess) {
      return this.#errorJson(401, "VF_TOKEN_EXPIRED", `req_${this.#nextSeq()}`);
    }

    const user = this.#usersById.get(this.#activeSession.userId);
    if (user === undefined) {
      return this.#errorJson(401, "VF_UNAUTHENTICATED", `req_${this.#nextSeq()}`);
    }
    return user;
  }

  #authorizeWorkspace(
    authorization: string | null,
    workspaceId: string,
  ):
    | {
        readonly user: IFakeUserRecord;
        readonly workspace: IFakeWorkspaceRecord;
        readonly member: IFakeMemberRecord;
      }
    | Response {
    const auth = this.#authenticate(authorization);
    if (auth instanceof Response) {
      return auth;
    }

    if (!WORKSPACE_ID_PATTERN.test(workspaceId)) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, [
        { field: "ws", rule: "pattern" },
      ]);
    }

    const workspace = this.#workspacesById.get(workspaceId);
    if (workspace === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }

    const members = this.#membersByWorkspace.get(workspaceId) ?? [];
    const member = members.find((m) => m.userId === auth.id);
    if (member === undefined) {
      return this.#errorJson(403, "VF_FORBIDDEN", `req_${this.#nextSeq()}`);
    }

    return { user: auth, workspace, member };
  }

  #handleMe(authorization: string | null): Response {
    const auth = this.#authenticate(authorization);
    if (auth instanceof Response) {
      return auth;
    }

    const workspaces: MeWorkspace[] = [];
    for (const workspace of this.#workspacesById.values()) {
      if (workspace.status !== "active") {
        continue;
      }
      const members = this.#membersByWorkspace.get(workspace.id) ?? [];
      const member = members.find((m) => m.userId === auth.id);
      if (member !== undefined) {
        workspaces.push({
          id: workspace.id,
          slug: workspace.slug,
          name: workspace.name,
          role: member.role,
        });
      }
    }

    const body: MeResponseEnvelope = {
      statusCode: 200,
      message: "OK",
      data: {
        user: {
          id: auth.id,
          email: auth.email,
          displayName: auth.display_name,
          version: 1,
        },
        workspaces,
      },
    };
    return this.#json(200, body);
  }

  #handleGetWorkspace(authorization: string | null, workspaceId: string): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }

    const envelope: WorkspaceResponseEnvelope = {
      statusCode: 200,
      message: "OK",
      data: {
        ...ctx.workspace,
        myRole: ctx.member.role,
      },
    };
    return this.#json(200, envelope);
  }

  #handleCreateWorkspace(
    authorization: string | null,
    idempotencyKey: string | null,
    body: BodyInit | null | undefined,
  ): Response {
    const auth = this.#authenticate(authorization);
    if (auth instanceof Response) {
      return auth;
    }

    if (this.#rateLimitSeconds !== null) {
      const retryAfter = this.#rateLimitSeconds;
      this.#rateLimitSeconds = null;
      return this.#errorJson(429, "VF_RATE_LIMITED", `req_${this.#nextSeq()}`, [], retryAfter);
    }

    const cacheKey =
      idempotencyKey !== null ? `${auth.id}:POST:/api/v1/workspaces:${idempotencyKey}` : null;
    if (cacheKey !== null) {
      const cached = this.#idempotencyResponses.get(cacheKey);
      if (cached !== undefined) {
        return this.#json(cached.status, cached.body);
      }
    }

    const parsed = parseJsonBody(body);
    if (!isRecord(parsed)) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }

    const rawName = parsed["name"];
    const rawSlug = parsed["slug"];
    const rawTimeZone = parsed["timeZone"];
    const details: ErrorDetail[] = [];

    const trimmedName = typeof rawName === "string" ? rawName.trim() : "";
    if (typeof rawName !== "string" || trimmedName.length < 1 || trimmedName.length > 100) {
      details.push({ field: "name", rule: "length" });
    }
    if (typeof rawSlug !== "string" || !SLUG_PATTERN.test(rawSlug)) {
      details.push({ field: "slug", rule: "pattern" });
    }
    if (
      rawTimeZone !== undefined &&
      (typeof rawTimeZone !== "string" || rawTimeZone.length === 0 || rawTimeZone.length > 64)
    ) {
      details.push({ field: "timeZone", rule: "length" });
    }

    if (details.length > 0) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, details);
    }

    const payload: CreateWorkspaceRequest = {
      name: trimmedName,
      slug: String(rawSlug),
      ...(typeof rawTimeZone === "string" ? { timeZone: rawTimeZone } : {}),
    };

    for (const existing of this.#workspacesById.values()) {
      if (existing.slug === payload.slug) {
        return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
      }
    }

    const workspace = this.seedWorkspace({
      slug: payload.slug,
      name: payload.name,
      ...(payload.timeZone !== undefined ? { timeZone: payload.timeZone } : {}),
      owner: auth,
    });

    const envelope: WorkspaceResponseEnvelope = {
      statusCode: 201,
      message: "Created",
      data: {
        ...workspace,
        myRole: "owner",
      },
    };

    if (cacheKey !== null) {
      this.#idempotencyResponses.set(cacheKey, { status: 201, body: envelope });
    }
    return this.#json(201, envelope);
  }

  #handleListMembers(
    authorization: string | null,
    workspaceId: string,
    searchParams: URLSearchParams,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }

    const page = parsePageParam(searchParams.get("page"), 1, 1, 10000);
    const limit = parsePageParam(searchParams.get("limit"), 50, 1, 100);
    if (page === null || limit === null) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }

    const allMembers = this.#membersByWorkspace.get(workspaceId) ?? [];
    const totalItems = allMembers.length;
    const totalPages = Math.ceil(totalItems / limit);
    const start = (page - 1) * limit;
    const slice: MemberResponse[] = allMembers.slice(start, start + limit).map((m) => ({
      id: m.id,
      userId: m.userId,
      email: m.email,
      displayName: m.displayName,
      role: m.role,
      version: m.version,
      joinedAt: m.joinedAt,
      invitedBy: m.invitedBy,
    }));

    const envelope: MemberResponsePage = {
      statusCode: 200,
      message: "OK",
      data: slice,
      meta: { page, limit, totalItems, totalPages },
    };
    return this.#json(200, envelope);
  }

  #handleChangeMemberRole(
    authorization: string | null,
    workspaceId: string,
    memberId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }

    if (!MEMBER_ID_PATTERN.test(memberId)) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, [
        { field: "memberId", rule: "pattern" },
      ]);
    }

    if (ctx.member.role !== "owner" && ctx.member.role !== "admin") {
      return this.#errorJson(403, "VF_FORBIDDEN", `req_${this.#nextSeq()}`);
    }

    const members = this.#membersByWorkspace.get(workspaceId) ?? [];
    const target = members.find((m) => m.id === memberId);
    if (target === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }

    const parsed = parseJsonBody(body);
    if (
      !isRecord(parsed) ||
      !isWorkspaceRole(parsed["role"]) ||
      typeof parsed["version"] !== "number" ||
      !Number.isInteger(parsed["version"]) ||
      parsed["version"] < 1
    ) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }

    const payload: ChangeMemberRoleRequest = {
      role: parsed["role"],
      version: parsed["version"],
    };

    if (ctx.member.role === "admin" && (target.role === "owner" || payload.role === "owner")) {
      return this.#errorJson(403, "VF_FORBIDDEN", `req_${this.#nextSeq()}`);
    }

    if (target.version !== payload.version) {
      return this.#errorJson(409, "VF_VERSION_CONFLICT", `req_${this.#nextSeq()}`);
    }

    const ownerCount = members.filter((m) => m.role === "owner").length;
    if (target.role === "owner" && payload.role !== "owner" && ownerCount <= 1) {
      return this.#errorJson(409, "VF_LAST_OWNER", `req_${this.#nextSeq()}`);
    }

    target.role = payload.role;
    target.version += 1;

    const envelope: MemberRoleResponseEnvelope = {
      statusCode: 200,
      message: "OK",
      data: {
        id: target.id,
        userId: target.userId,
        role: target.role,
        version: target.version,
        joinedAt: target.joinedAt,
      },
    };
    return this.#json(200, envelope);
  }

  #handleRemoveMember(
    authorization: string | null,
    workspaceId: string,
    memberId: string,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }

    if (!MEMBER_ID_PATTERN.test(memberId)) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, [
        { field: "memberId", rule: "pattern" },
      ]);
    }

    if (ctx.member.role !== "owner" && ctx.member.role !== "admin") {
      return this.#errorJson(403, "VF_FORBIDDEN", `req_${this.#nextSeq()}`);
    }

    const members = this.#membersByWorkspace.get(workspaceId) ?? [];
    const targetIndex = members.findIndex((m) => m.id === memberId);
    const target = targetIndex >= 0 ? members[targetIndex] : undefined;
    if (target === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }

    if (ctx.member.role === "admin" && target.role === "owner") {
      return this.#errorJson(403, "VF_FORBIDDEN", `req_${this.#nextSeq()}`);
    }

    const ownerCount = members.filter((m) => m.role === "owner").length;
    if (target.role === "owner" && ownerCount <= 1) {
      return this.#errorJson(409, "VF_LAST_OWNER", `req_${this.#nextSeq()}`);
    }

    members.splice(targetIndex, 1);
    const envelope: MessageResponse = {
      statusCode: 200,
      message: "Member removed",
    };
    return this.#json(200, envelope);
  }

  #handleListInvites(
    authorization: string | null,
    workspaceId: string,
    searchParams: URLSearchParams,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }

    if (ctx.member.role !== "owner" && ctx.member.role !== "admin") {
      return this.#errorJson(403, "VF_FORBIDDEN", `req_${this.#nextSeq()}`);
    }

    const page = parsePageParam(searchParams.get("page"), 1, 1, 10000);
    const limit = parsePageParam(searchParams.get("limit"), 50, 1, 100);
    if (page === null || limit === null) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }

    const status = searchParams.get("status");
    const allInvites = (this.#invitesByWorkspace.get(workspaceId) ?? []).filter((inv) => {
      if (status === "open" || status === null) {
        return !inv.accepted && !inv.cancelled;
      }
      return true;
    });

    const totalItems = allInvites.length;
    const totalPages = Math.ceil(totalItems / limit);
    const start = (page - 1) * limit;
    const now = Date.now();
    const slice: InviteResponse[] = allInvites.slice(start, start + limit).map((inv) => ({
      id: inv.id,
      email: inv.email,
      role: inv.role,
      expiresAt: inv.expiresAt,
      expired: inv.expired || now >= Date.parse(inv.expiresAt),
      createdAt: inv.createdAt,
      createdBy: inv.createdBy,
    }));

    const envelope: InviteResponsePage = {
      statusCode: 200,
      message: "OK",
      data: slice,
      meta: { page, limit, totalItems, totalPages },
    };
    return this.#json(200, envelope);
  }

  #handleCreateInvite(
    authorization: string | null,
    workspaceId: string,
    idempotencyKey: string | null,
    body: BodyInit | null | undefined,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }

    if (ctx.member.role !== "owner" && ctx.member.role !== "admin") {
      return this.#errorJson(403, "VF_FORBIDDEN", `req_${this.#nextSeq()}`);
    }

    if (this.#rateLimitSeconds !== null) {
      const retryAfter = this.#rateLimitSeconds;
      this.#rateLimitSeconds = null;
      return this.#errorJson(429, "VF_RATE_LIMITED", `req_${this.#nextSeq()}`, [], retryAfter);
    }

    const cacheKey =
      idempotencyKey !== null
        ? `${ctx.user.id}:POST:/api/v1/workspaces/${workspaceId}/invites:${idempotencyKey}`
        : null;
    if (cacheKey !== null) {
      const cached = this.#idempotencyResponses.get(cacheKey);
      if (cached !== undefined) {
        return this.#json(cached.status, cached.body);
      }
    }

    const parsed = parseJsonBody(body);
    if (
      !isRecord(parsed) ||
      typeof parsed["email"] !== "string" ||
      !parsed["email"].includes("@") ||
      parsed["email"].trim().length > 254 ||
      !isInviteRole(parsed["role"])
    ) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }

    const payload: CreateInviteRequest = {
      email: parsed["email"].trim().toLowerCase(),
      role: parsed["role"],
    };

    const members = this.#membersByWorkspace.get(workspaceId) ?? [];
    if (members.some((m) => m.email.toLowerCase() === payload.email)) {
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }

    const invites = this.#invitesByWorkspace.get(workspaceId) ?? [];
    const now = Date.now();
    if (
      invites.some(
        (inv) =>
          inv.email === payload.email &&
          !inv.accepted &&
          !inv.cancelled &&
          !inv.expired &&
          now < Date.parse(inv.expiresAt),
      )
    ) {
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }

    const invite = this.seedInvite(workspaceId, {
      email: payload.email,
      role: payload.role,
      createdBy: ctx.user.id,
    });
    this.#inbox.push({
      email: invite.email,
      token: invite.token,
      link: `/invite#token=${invite.token}`,
    });

    const envelope: InviteResponseEnvelope = {
      statusCode: 201,
      message: "Created",
      data: {
        id: invite.id,
        email: invite.email,
        role: invite.role,
        expiresAt: invite.expiresAt,
        expired: false,
        createdAt: invite.createdAt,
        createdBy: invite.createdBy,
      },
    };

    if (cacheKey !== null) {
      this.#idempotencyResponses.set(cacheKey, { status: 201, body: envelope });
    }
    return this.#json(201, envelope);
  }

  #handleCancelInvite(
    authorization: string | null,
    workspaceId: string,
    inviteId: string,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }

    if (!INVITE_ID_PATTERN.test(inviteId)) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, [
        { field: "inviteId", rule: "pattern" },
      ]);
    }

    if (ctx.member.role !== "owner" && ctx.member.role !== "admin") {
      return this.#errorJson(403, "VF_FORBIDDEN", `req_${this.#nextSeq()}`);
    }

    const invites = this.#invitesByWorkspace.get(workspaceId) ?? [];
    const invite = invites.find((inv) => inv.id === inviteId && !inv.cancelled);
    if (invite === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }

    if (invite.accepted) {
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }

    invite.cancelled = true;
    const envelope: MessageResponse = {
      statusCode: 200,
      message: "Invite cancelled",
    };
    return this.#json(200, envelope);
  }

  #validationJson(details: readonly ErrorDetail[]): Response {
    return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, details);
  }

  #findUpstream(workspaceId: string, upstreamId: string): FakeUpstreamRecord | undefined {
    return this.#upstreams.find((u) => u.workspaceId === workspaceId && u.id === upstreamId);
  }

  /** The upstream a write may change, or the 404 or 409 that the API answers. */
  #writableUpstream(workspaceId: string, upstreamId: string): FakeUpstreamRecord | Response {
    const upstream = this.#findUpstream(workspaceId, upstreamId);
    if (upstream === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    if (upstream.archivedAt !== null) {
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }
    return upstream;
  }

  #upstreamJson(status: number, message: string, upstream: FakeUpstreamRecord): Response {
    const envelope: UpstreamResponseEnvelope = {
      statusCode: status,
      message,
      data: toUpstreamResponse(upstream),
    };
    return this.#json(status, envelope);
  }

  #touchUpstream(upstream: FakeUpstreamRecord): void {
    upstream.version += 1;
    upstream.updatedAt = new Date().toISOString();
  }

  #handleListUpstreams(
    authorization: string | null,
    workspaceId: string,
    searchParams: URLSearchParams,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }

    const page = parsePageParam(searchParams.get("page"), 1, 1, 10000);
    const limit = parsePageParam(searchParams.get("limit"), 50, 1, 100);
    const kind = searchParams.get("kind");
    if (page === null || limit === null || (kind !== null && !isOneOf(UPSTREAM_KINDS, kind))) {
      return this.#validationJson([]);
    }

    const upstreams = this.#upstreams.filter(
      (upstream) =>
        upstream.workspaceId === workspaceId &&
        upstream.archivedAt === null &&
        (kind === null || upstream.kind === kind),
    );
    const totalItems = upstreams.length;
    const start = (page - 1) * limit;
    const envelope: UpstreamResponsePage = {
      statusCode: 200,
      message: "Upstreams retrieved.",
      data: upstreams.slice(start, start + limit).map(toUpstreamResponse),
      meta: { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) },
    };
    return this.#json(200, envelope);
  }

  #handleAddUpstream(
    authorization: string | null,
    workspaceId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    const parsed = parseJsonBody(body);
    if (!isRecord(parsed)) {
      return this.#validationJson([]);
    }
    const details = [
      ...unknownFieldDetails(parsed, [
        "name",
        "kind",
        "provider",
        "baseUrl",
        "transport",
        "authType",
        "authHeaderName",
        "credential",
      ]),
      ...addUpstreamDetails(parsed),
    ];
    if (details.length > 0) {
      return this.#validationJson(details);
    }
    const nameTaken = this.#upstreams.some(
      (upstream) =>
        upstream.workspaceId === workspaceId &&
        upstream.archivedAt === null &&
        upstream.name === parsed["name"],
    );
    if (nameTaken) {
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }
    const upstream = this.seedUpstream(workspaceId, upstreamSettingsFrom(parsed));
    return this.#upstreamJson(201, "Upstream added.", upstream);
  }

  #handleTestConnection(
    authorization: string | null,
    workspaceId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    const parsed = parseJsonBody(body);
    if (!isRecord(parsed)) {
      return this.#validationJson([]);
    }
    const details = [
      ...unknownFieldDetails(parsed, [
        "kind",
        "baseUrl",
        "transport",
        "authType",
        "authHeaderName",
        "credential",
      ]),
      ...testConnectionDetails(parsed),
    ];
    if (details.length > 0) {
      return this.#validationJson(details);
    }
    const envelope: ConnectionTestResponseEnvelope = {
      statusCode: 200,
      message: "Upstream reachable.",
      data: {
        reachable: true,
        toolCount: 6,
        durationMs: 140,
        transport: parsed["transport"] === "sse" ? "sse" : "streamable_http",
      },
    };
    return this.#json(200, envelope);
  }

  #handleGetUpstream(
    authorization: string | null,
    workspaceId: string,
    upstreamId: string,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }
    const upstream = this.#findUpstream(workspaceId, upstreamId);
    if (upstream === undefined || upstream.archivedAt !== null) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    const envelope: UpstreamDetailResponseEnvelope = {
      statusCode: 200,
      message: "Upstream retrieved.",
      data: { ...toUpstreamResponse(upstream), grantedAgents: upstream.grantedAgents },
    };
    return this.#json(200, envelope);
  }

  #handleUpdateUpstream(
    authorization: string | null,
    workspaceId: string,
    upstreamId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    const parsed = parseJsonBody(body);
    if (!isRecord(parsed)) {
      return this.#validationJson([]);
    }
    const { version, baseUrl, transport, status, credential } = parsed;
    const details = unknownFieldDetails(parsed, [
      "version",
      "baseUrl",
      "transport",
      "status",
      "credential",
    ]);
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
      details.push({ field: "version", rule: "isInt" });
    }
    if (status !== undefined && status !== "active" && status !== "disabled") {
      details.push({ field: "status", rule: "isIn" });
    }
    if (transport !== undefined && transport !== "streamable_http" && transport !== "sse") {
      details.push({ field: "transport", rule: "isIn" });
    }
    if (baseUrl !== undefined) {
      details.push(...baseUrlDetails(baseUrl));
    }
    if (details.length > 0) {
      return this.#validationJson(details);
    }

    const upstream = this.#writableUpstream(workspaceId, upstreamId);
    if (upstream instanceof Response) {
      return upstream;
    }
    if (version !== upstream.version) {
      return this.#errorJson(409, "VF_VERSION_CONFLICT", `req_${this.#nextSeq()}`);
    }
    const urlChanged = baseUrl !== undefined && baseUrl !== upstream.baseUrl;
    if (credential !== undefined || (urlChanged && upstream.authType !== "none")) {
      const refusedCredential = credentialDetails(upstream.authType, credential);
      if (refusedCredential.length > 0) {
        return this.#validationJson(refusedCredential);
      }
    }

    Object.assign(
      upstream,
      baseUrl !== undefined ? { baseUrl } : {},
      transport !== undefined ? { transport } : {},
      status !== undefined ? { status } : {},
      credential !== undefined
        ? {
            credentialVersion: (upstream.credentialVersion ?? 0) + 1,
            credentialHint: credentialHint(credential),
          }
        : {},
    );
    if (urlChanged) {
      for (const tool of this.#toolsOf(upstreamId)) {
        tool.approvedFingerprintId = null;
        touchTool(tool);
      }
    }
    this.#touchUpstream(upstream);
    return this.#upstreamJson(200, "Upstream updated.", upstream);
  }

  #handleRotateCredential(
    authorization: string | null,
    workspaceId: string,
    upstreamId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    const parsed = parseJsonBody(body);
    if (!isRecord(parsed)) {
      return this.#validationJson([]);
    }
    const details = [
      ...unknownFieldDetails(parsed, ["authType", "authHeaderName", "credential"]),
      ...authDetails(parsed),
    ];
    if (details.length > 0) {
      return this.#validationJson(details);
    }
    const upstream = this.#writableUpstream(workspaceId, upstreamId);
    if (upstream instanceof Response) {
      return upstream;
    }

    const { authType, authHeaderName, credential } = parsed;
    Object.assign(upstream, {
      authType,
      authHeaderName: authHeaderName ?? null,
      credentialVersion: credential === undefined ? null : (upstream.credentialVersion ?? 0) + 1,
      credentialHint: credentialHint(credential),
    });
    this.#touchUpstream(upstream);
    return this.#upstreamJson(201, "Credential rotated.", upstream);
  }

  #handleArchiveUpstream(
    authorization: string | null,
    workspaceId: string,
    upstreamId: string,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    const upstream = this.#writableUpstream(workspaceId, upstreamId);
    if (upstream instanceof Response) {
      return upstream;
    }
    if (upstream.grantedAgents.length > 0) {
      return this.#errorJson(409, "VF_IN_USE", `req_${this.#nextSeq()}`);
    }
    upstream.archivedAt = new Date().toISOString();
    for (const tool of this.#toolsOf(upstreamId)) {
      tool.archived = true;
    }
    this.#touchUpstream(upstream);
    return this.#upstreamJson(200, "Upstream archived.", upstream);
  }

  #toolsOf(upstreamId: string): IFakeToolRecord[] {
    return this.#tools.filter((tool) => tool.upstreamId === upstreamId);
  }

  #findTool(workspaceId: string, toolId: string): IFakeToolRecord | undefined {
    return this.#tools.find(
      (tool) => tool.workspaceId === workspaceId && tool.id === toolId && !tool.archived,
    );
  }

  #handleSyncTools(
    authorization: string | null,
    workspaceId: string,
    upstreamId: string,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    const upstream = this.#writableUpstream(workspaceId, upstreamId);
    if (upstream instanceof Response) {
      return upstream;
    }
    if (upstream.kind !== "mcp_remote" || upstream.status === "disabled") {
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }
    const failure = this.#syncFailures.get(upstreamId);
    if (failure !== undefined) {
      if (failure.status === 422) {
        upstream.status = "unreachable";
        this.#touchUpstream(upstream);
      }
      return this.#errorJson(
        failure.status,
        failure.code,
        `req_${this.#nextSeq()}`,
        failure.details,
        failure.retryAfterSeconds,
      );
    }
    const result = applySync(
      this.#toolsOf(upstreamId),
      this.#servedTools.get(upstreamId) ?? [],
      (name, definition) =>
        this.seedTool(workspaceId, { upstreamId, name, versions: [{ definition }] }),
    );
    upstream.status = "active";
    upstream.lastSyncedAt = result.syncedAt;
    this.#touchUpstream(upstream);
    const envelope: SyncResultEnvelope = {
      statusCode: 200,
      message: "Tools synced.",
      data: result,
    };
    return this.#json(200, envelope);
  }

  #handleListTools(
    authorization: string | null,
    workspaceId: string,
    searchParams: URLSearchParams,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }
    const page = parsePageParam(searchParams.get("page"), 1, 1, 10000);
    const limit = parsePageParam(searchParams.get("limit"), 50, 1, 100);
    const status = searchParams.get("status");
    const upstreamId = searchParams.get("upstreamId");
    if (page === null || limit === null || (status !== null && !isOneOf(TOOL_STATUSES, status))) {
      return this.#validationJson([]);
    }
    const tools = this.#tools
      .filter(
        (tool) =>
          tool.workspaceId === workspaceId &&
          !tool.archived &&
          (upstreamId === null || tool.upstreamId === upstreamId),
      )
      .map(toToolResponse)
      .filter((tool) => status === null || tool.status === status);
    const start = (page - 1) * limit;
    const envelope: ToolResponsePage = {
      statusCode: 200,
      message: "Tools retrieved.",
      data: tools.slice(start, start + limit),
      meta: {
        page,
        limit,
        totalItems: tools.length,
        totalPages: Math.ceil(tools.length / limit),
      },
    };
    return this.#json(200, envelope);
  }

  #handleGetTool(authorization: string | null, workspaceId: string, toolId: string): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }
    const tool = this.#findTool(workspaceId, toolId);
    if (tool === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    const envelope: ToolDetailResponseEnvelope = {
      statusCode: 200,
      message: "Tool retrieved.",
      data: { ...toToolResponse(tool), currentDefinition: currentFingerprint(tool).definition },
    };
    return this.#json(200, envelope);
  }

  #handleUpdateTool(
    authorization: string | null,
    workspaceId: string,
    toolId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    const parsed = parseJsonBody(body);
    if (!isRecord(parsed)) {
      return this.#validationJson([]);
    }
    const details = unknownFieldDetails(parsed, ["version", "status", ...LABEL_FIELDS]);
    const { version, status } = parsed;
    if (typeof version !== "number") {
      details.push({ field: "version", rule: "isInt" });
    }
    if (status !== undefined && status !== "active" && status !== "disabled") {
      details.push({ field: "status", rule: "isIn" });
    }
    if (details.length > 0) {
      return this.#validationJson(details);
    }
    const tool = this.#findTool(workspaceId, toolId);
    if (tool === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    if (version !== tool.version) {
      return this.#errorJson(409, "VF_VERSION_CONFLICT", `req_${this.#nextSeq()}`);
    }
    for (const field of LABEL_FIELDS) {
      const value = parsed[field];
      if (typeof value === "boolean") {
        tool.labels = { ...tool.labels, [field]: value };
        tool.labelSource = "confirmed";
      }
    }
    if (status !== undefined) {
      tool.disabled = status === "disabled";
    }
    touchTool(tool);
    const envelope: ToolResponseEnvelope = {
      statusCode: 200,
      message: "Tool updated.",
      data: toToolResponse(tool),
    };
    return this.#json(200, envelope);
  }

  #handleListFingerprints(
    authorization: string | null,
    workspaceId: string,
    toolId: string,
    searchParams: URLSearchParams,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }
    const page = parsePageParam(searchParams.get("page"), 1, 1, 10000);
    const limit = parsePageParam(searchParams.get("limit"), 20, 1, 20);
    if (page === null || limit === null) {
      return this.#validationJson([]);
    }
    const tool = this.#findTool(workspaceId, toolId);
    if (tool === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    const newestFirst = [...tool.fingerprints].reverse();
    const start = (page - 1) * limit;
    const envelope: ToolFingerprintResponsePage = {
      statusCode: 200,
      message: "Definitions retrieved.",
      data: newestFirst
        .slice(start, start + limit)
        .map((fingerprint) => toFingerprintResponse(tool, fingerprint)),
      meta: {
        page,
        limit,
        totalItems: newestFirst.length,
        totalPages: Math.ceil(newestFirst.length / limit),
      },
    };
    return this.#json(200, envelope);
  }

  #handleReviewFingerprint(
    authorization: string | null,
    workspaceId: string,
    toolId: string,
    fingerprintId: string,
    review: typeof approveFingerprint,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    const tool = this.#findTool(workspaceId, toolId);
    const fingerprint = tool?.fingerprints.find(({ id }) => id === fingerprintId);
    if (tool === undefined || fingerprint === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    const errorCode = review(tool, fingerprint, this.#activeSession?.userId ?? "");
    if (errorCode !== null) {
      return this.#errorJson(409, errorCode, `req_${this.#nextSeq()}`);
    }
    const envelope: ToolResponseEnvelope = {
      statusCode: 200,
      message: "Definition reviewed.",
      data: toToolResponse(tool),
    };
    return this.#json(200, envelope);
  }

  /** Null when the member may change agents, keys and upstreams, else the 403 (or access error). */
  #refuseUnlessAgentManager(authorization: string | null, workspaceId: string): Response | null {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }
    if (ctx.member.role !== "owner" && ctx.member.role !== "admin") {
      return this.#errorJson(403, "VF_FORBIDDEN", `req_${this.#nextSeq()}`);
    }
    return null;
  }

  #findAgent(workspaceId: string, agentId: string): FakeAgentRecord | undefined {
    return this.#agents.find((a) => a.workspaceId === workspaceId && a.id === agentId);
  }

  #agentNameTaken(workspaceId: string, name: string): boolean {
    return this.#agents.some(
      (a) => a.workspaceId === workspaceId && a.name === name && a.archivedAt === null,
    );
  }

  #handleListAgents(
    authorization: string | null,
    workspaceId: string,
    searchParams: URLSearchParams,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }

    const page = parsePageParam(searchParams.get("page"), 1, 1, 10000);
    const limit = parsePageParam(searchParams.get("limit"), 50, 1, 100);
    const status = searchParams.get("status");
    if (
      page === null ||
      limit === null ||
      (status !== null && status !== "archived" && !isOneOf(AGENT_STATUSES, status))
    ) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }

    const agents = this.#agents.filter((agent) => {
      if (agent.workspaceId !== workspaceId) {
        return false;
      }
      if (status === "archived") {
        return agent.archivedAt !== null;
      }
      return agent.archivedAt === null && (status === null || agent.status === status);
    });

    const totalItems = agents.length;
    const start = (page - 1) * limit;
    const envelope: AgentResponsePage = {
      statusCode: 200,
      message: "Agents retrieved.",
      data: agents.slice(start, start + limit).map(toAgentResponse),
      meta: { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) },
    };
    return this.#json(200, envelope);
  }

  #handleCreateAgent(
    authorization: string | null,
    workspaceId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }

    const parsed = parseJsonBody(body);
    if (!isRecord(parsed)) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }
    const name = parsed["name"];
    const details = [
      ...unknownFieldDetails(parsed, ["name", ...AGENT_SETTING_FIELDS]),
      ...agentSettingDetails(parsed),
    ];
    if (parsed["environment"] === undefined) {
      details.push({ field: "environment", rule: "isIn" });
    }
    if (typeof name !== "string" || !AGENT_NAME_PATTERN.test(name)) {
      details.push({ field: "name", rule: "pattern" });
    }
    if (typeof name !== "string" || details.length > 0) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, details);
    }
    if (this.#agentNameTaken(workspaceId, name)) {
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }

    const agent = this.seedAgent(workspaceId, { ...agentSettingsFrom(parsed), name });
    const envelope: AgentResponseEnvelope = {
      statusCode: 201,
      message: "Agent created.",
      data: toAgentResponse(agent),
    };
    return this.#json(201, envelope);
  }

  #handleGetAgent(authorization: string | null, workspaceId: string, agentId: string): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }
    const agent = this.#findAgent(workspaceId, agentId);
    if (agent === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    const envelope: AgentDetailResponseEnvelope = {
      statusCode: 200,
      message: "Agent retrieved.",
      data: { ...toAgentResponse(agent), grants: agent.grants },
    };
    return this.#json(200, envelope);
  }

  /** The agent whose grants a write may change, or the 403, 404 or 409 that the API answers. */
  #writableAgent(
    authorization: string | null,
    workspaceId: string,
    agentId: string,
  ): FakeAgentRecord | Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    const agent = this.#findAgent(workspaceId, agentId);
    if (agent === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    if (agent.archivedAt !== null) {
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }
    return agent;
  }

  #handleSetGrant(
    authorization: string | null,
    workspaceId: string,
    agentId: string,
    upstreamId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const agent = this.#writableAgent(authorization, workspaceId, agentId);
    if (agent instanceof Response) {
      return agent;
    }
    const upstream = this.#findUpstream(workspaceId, upstreamId);
    if (upstream === undefined || upstream.archivedAt !== null) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    const parsed = parseJsonBody(body);
    if (!isRecord(parsed)) {
      return this.#validationJson([]);
    }
    const listedTools = this.#toolsOf(upstreamId)
      .filter((tool) => !tool.archived)
      .map((tool) => tool.name);
    const settings = readGrant(parsed, upstream.kind, listedTools);
    if ("rule" in settings) {
      return this.#validationJson([settings]);
    }
    const envelope: GrantResponseEnvelope = {
      statusCode: 200,
      message: "Grant saved.",
      data: this.seedGrant(agent, upstream, settings),
    };
    return this.#json(200, envelope);
  }

  #handleRemoveGrant(
    authorization: string | null,
    workspaceId: string,
    agentId: string,
    upstreamId: string,
  ): Response {
    const agent = this.#writableAgent(authorization, workspaceId, agentId);
    if (agent instanceof Response) {
      return agent;
    }
    if (!agent.grants.some((grant) => grant.upstreamId === upstreamId)) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    this.removeGrant(agent, upstreamId);
    const envelope: MessageResponse = { statusCode: 200, message: "Grant removed." };
    return this.#json(200, envelope);
  }

  #handleUpdateAgent(
    authorization: string | null,
    workspaceId: string,
    agentId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }

    const parsed = parseJsonBody(body);
    if (!isRecord(parsed)) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }
    const { version, status } = parsed;
    const details = [
      ...unknownFieldDetails(parsed, ["version", "status", ...AGENT_SETTING_FIELDS]),
      ...agentSettingDetails(parsed),
    ];
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
      details.push({ field: "version", rule: "isInt" });
    }
    if (status !== undefined && !isOneOf(AGENT_STATUSES, status)) {
      details.push({ field: "status", rule: "isIn" });
    }
    if (details.length > 0) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, details);
    }

    const agent = this.#findAgent(workspaceId, agentId);
    if (agent === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    if (agent.archivedAt !== null) {
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }
    if (version !== agent.version) {
      return this.#errorJson(409, "VF_VERSION_CONFLICT", `req_${this.#nextSeq()}`);
    }

    const before = JSON.stringify(agent);
    Object.assign(
      agent,
      agentSettingsFrom(parsed),
      isOneOf(AGENT_STATUSES, status) ? { status } : {},
    );
    if (JSON.stringify(agent) !== before) {
      agent.version += 1;
      agent.updatedAt = new Date().toISOString();
    }

    const envelope: AgentResponseEnvelope = {
      statusCode: 200,
      message: "Agent updated.",
      data: toAgentResponse(agent),
    };
    return this.#json(200, envelope);
  }

  #handleArchiveAgent(
    authorization: string | null,
    workspaceId: string,
    agentId: string,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    const agent = this.#findAgent(workspaceId, agentId);
    if (agent === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    if (agent.archivedAt !== null) {
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }

    const now = new Date().toISOString();
    agent.archivedAt = now;
    agent.updatedAt = now;
    agent.version += 1;
    for (const key of this.#agentKeys) {
      if (key.agentId === agent.id && agentKeyState(key) === "active") {
        key.revokedAt = now;
        key.revokeReason = "other";
      }
    }

    const envelope: AgentResponseEnvelope = {
      statusCode: 200,
      message: "Agent archived.",
      data: toAgentResponse(agent),
    };
    return this.#json(200, envelope);
  }

  #handleListAgentKeys(
    authorization: string | null,
    workspaceId: string,
    agentId: string,
    searchParams: URLSearchParams,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }

    const page = parsePageParam(searchParams.get("page"), 1, 1, 10000);
    const limit = parsePageParam(searchParams.get("limit"), 50, 1, 100);
    if (page === null || limit === null) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }
    const agent = this.#findAgent(workspaceId, agentId);
    if (agent === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }

    const newestFirst = this.#agentKeys
      .filter((key) => key.agentId === agent.id)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const totalItems = newestFirst.length;
    const start = (page - 1) * limit;
    const envelope: AgentKeyResponsePage = {
      statusCode: 200,
      message: "Keys retrieved.",
      data: newestFirst.slice(start, start + limit).map(toAgentKeyResponse),
      meta: { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) },
    };
    return this.#json(200, envelope);
  }

  #handleCreateAgentKey(
    authorization: string | null,
    workspaceId: string,
    agentId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }

    const parsed = parseJsonBody(body);
    if (!isRecord(parsed)) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }
    const { mode = "live", expiresAt } = parsed;
    const details = unknownFieldDetails(parsed, ["mode", "expiresAt"]);
    if (!isOneOf(AGENT_KEY_MODES, mode)) {
      details.push({ field: "mode", rule: "isIn" });
    }
    const now = Date.now();
    if (expiresAt !== undefined) {
      const lifetime = typeof expiresAt === "string" ? Date.parse(expiresAt) - now : Number.NaN;
      if (Number.isNaN(lifetime)) {
        details.push({ field: "expiresAt", rule: "isRFC3339" });
      } else if (lifetime <= 0 || lifetime > MAX_KEY_LIFETIME_MS) {
        details.push({ field: "expiresAt", rule: "range" });
      }
    }
    if (!isOneOf(AGENT_KEY_MODES, mode) || details.length > 0) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, details);
    }

    const agent = this.#findAgent(workspaceId, agentId);
    if (agent === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    if (agent.archivedAt !== null) {
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }
    const activeKeys = this.#agentKeys.filter(
      (key) => key.agentId === agent.id && agentKeyState(key) === "active",
    );
    if (activeKeys.length >= MAX_ACTIVE_KEYS) {
      return this.#errorJson(409, "VF_KEY_LIMIT", `req_${this.#nextSeq()}`);
    }

    const secret = `vf_${mode}_${randomKeyPart()}`;
    this.#issuedAgentKeys.push(secret);
    const key = this.seedAgentKey(agent, {
      mode,
      keyPrefix: secret.slice(0, KEY_PREFIX_LENGTH),
      createdAt: new Date(now).toISOString(),
      expiresAt: typeof expiresAt === "string" ? new Date(expiresAt).toISOString() : null,
    });
    const envelope: CreatedAgentKeyResponseEnvelope = {
      statusCode: 201,
      message: "Key created.",
      data: { ...toAgentKeyResponse(key), secret },
    };
    return this.#json(201, envelope);
  }

  #handleRevokeAgentKey(
    authorization: string | null,
    workspaceId: string,
    keyId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }

    const parsed = parseJsonBody(body);
    if (!isRecord(parsed)) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }
    const { reason = "other" } = parsed;
    const details = unknownFieldDetails(parsed, ["reason"]);
    if (!isOneOf(KEY_REVOKE_REASONS, reason)) {
      details.push({ field: "reason", rule: "isIn" });
    }
    if (!isOneOf(KEY_REVOKE_REASONS, reason) || details.length > 0) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, details);
    }

    const key = this.#agentKeys.find((k) => k.workspaceId === workspaceId && k.id === keyId);
    if (key === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    if (key.revokedAt !== null) {
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }
    key.revokedAt = new Date().toISOString();
    key.revokeReason = reason;

    const envelope: AgentKeyResponseEnvelope = {
      statusCode: 200,
      message: "Key revoked.",
      data: toAgentKeyResponse(key),
    };
    return this.#json(200, envelope);
  }

  #handleAcceptInvite(authorization: string | null, body: BodyInit | null | undefined): Response {
    const auth = this.#authenticate(authorization);
    if (auth instanceof Response) {
      return auth;
    }

    const parsed = parseJsonBody(body);
    if (
      !isRecord(parsed) ||
      typeof parsed["token"] !== "string" ||
      parsed["token"].length === 0 ||
      parsed["token"].length > 43
    ) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, [
        { field: "token", rule: "length" },
      ]);
    }

    const payload: AcceptInviteRequest = { token: parsed["token"] };
    let matched: IFakeInviteRecord | undefined;
    for (const invites of this.#invitesByWorkspace.values()) {
      const found = invites.find((inv) => inv.token === payload.token);
      if (found !== undefined) {
        matched = found;
        break;
      }
    }

    if (matched === undefined || matched.cancelled || matched.accepted) {
      return this.#errorJson(400, "VF_TOKEN_INVALID", `req_${this.#nextSeq()}`);
    }

    if (matched.expired || Date.now() >= Date.parse(matched.expiresAt)) {
      return this.#errorJson(410, "VF_INVITE_EXPIRED", `req_${this.#nextSeq()}`);
    }

    if (matched.email !== auth.email.toLowerCase()) {
      return this.#errorJson(403, "VF_FORBIDDEN", `req_${this.#nextSeq()}`);
    }

    const members = this.#membersByWorkspace.get(matched.workspaceId) ?? [];
    const existing = members.find((m) => m.userId === auth.id);
    if (existing !== undefined) {
      const envelope: AcceptInviteResponseEnvelope = {
        statusCode: 200,
        message: "OK",
        data: {
          workspaceId: matched.workspaceId,
          role: existing.role,
        },
      };
      return this.#json(200, envelope);
    }

    matched.accepted = true;
    this.seedMember(matched.workspaceId, auth, matched.role, {
      invitedBy: this.#inviterForUser(matched.createdBy),
    });
    const envelope: AcceptInviteResponseEnvelope = {
      statusCode: 200,
      message: "OK",
      data: {
        workspaceId: matched.workspaceId,
        role: matched.role,
      },
    };
    return this.#json(200, envelope);
  }

  #issueSession(user: IFakeUserRecord): SessionResponse {
    const { accessToken } = this.seedSession(user);
    return {
      accessToken,
      expiresIn: 900,
      tokenType: "Bearer",
      user: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        emailVerifiedAt: user.email_verified_at,
      },
    };
  }

  #json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: {
        "Content-Type": "application/json",
        "x-request-id": `req_${this.#nextSeq()}`,
      },
    });
  }

  #errorJson(
    status: number,
    code: ErrorCode,
    requestId: string,
    details: readonly ErrorDetail[] = [],
    retryAfterSeconds?: number,
  ): Response {
    const payload: ErrorResponse = {
      statusCode: status,
      message: code,
      error: {
        code,
        ruleId: null,
        requestId,
        retryable: status >= 500 || status === 429,
        ...(details.length > 0 ? { details: [...details] } : {}),
      },
    };
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-request-id": requestId,
    };
    if (retryAfterSeconds !== undefined) {
      headers["Retry-After"] = String(retryAfterSeconds);
    }
    return new Response(JSON.stringify(payload), { status, headers });
  }

  #inviterForUser(userId: string): MemberInviterResponse {
    const inviter = this.#usersById.get(userId);
    return {
      userId,
      displayName: inviter !== undefined ? inviter.display_name : null,
    };
  }

  #findInviteByToken(token: string): IFakeInviteRecord | undefined {
    for (const invites of this.#invitesByWorkspace.values()) {
      const found = invites.find((inv) => inv.token === token);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  }

  #handlePreviewInvite(body: BodyInit | null | undefined): Response {
    if (this.#rateLimitSeconds !== null) {
      const retryAfter = this.#rateLimitSeconds;
      this.#rateLimitSeconds = null;
      return this.#errorJson(429, "VF_RATE_LIMITED", `req_${this.#nextSeq()}`, [], retryAfter);
    }

    const parsed = parseJsonBody(body);
    if (
      !isRecord(parsed) ||
      typeof parsed["token"] !== "string" ||
      parsed["token"].length === 0 ||
      parsed["token"].length > 43
    ) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, [
        { field: "token", rule: "length" },
      ]);
    }

    const matched = this.#findInviteByToken(parsed["token"]);
    if (matched === undefined || matched.cancelled || matched.accepted) {
      return this.#errorJson(400, "VF_TOKEN_INVALID", `req_${this.#nextSeq()}`);
    }
    if (matched.expired || Date.now() >= Date.parse(matched.expiresAt)) {
      return this.#errorJson(410, "VF_INVITE_EXPIRED", `req_${this.#nextSeq()}`);
    }

    const ws = this.#workspacesById.get(matched.workspaceId);
    const inviter = this.#usersById.get(matched.createdBy);
    const accountExists = this.#usersByEmail.has(matched.email);
    const envelope: InvitePreviewResponseEnvelope = {
      statusCode: 200,
      message: "OK",
      data: {
        workspaceName: ws?.name ?? "",
        inviterDisplayName: inviter !== undefined ? inviter.display_name : null,
        email: matched.email,
        role: matched.role,
        expiresAt: matched.expiresAt,
        accountExists,
      },
    };
    return this.#json(200, envelope);
  }

  #handleInviteSignUp(body: BodyInit | null | undefined): Response {
    if (this.#rateLimitSeconds !== null) {
      const retryAfter = this.#rateLimitSeconds;
      this.#rateLimitSeconds = null;
      return this.#errorJson(429, "VF_RATE_LIMITED", `req_${this.#nextSeq()}`, [], retryAfter);
    }

    const parsed = parseJsonBody(body);
    if (
      !isRecord(parsed) ||
      typeof parsed["token"] !== "string" ||
      typeof parsed["displayName"] !== "string" ||
      typeof parsed["password"] !== "string"
    ) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }

    const payload: InviteSignUpRequest = {
      token: parsed["token"],
      displayName: parsed["displayName"],
      password: parsed["password"],
    };

    if (payload.token.length === 0 || payload.token.length > 43) {
      return this.#errorJson(400, "VF_TOKEN_INVALID", `req_${this.#nextSeq()}`);
    }

    const matched = this.#findInviteByToken(payload.token);
    if (matched === undefined || matched.cancelled || matched.accepted) {
      return this.#errorJson(400, "VF_TOKEN_INVALID", `req_${this.#nextSeq()}`);
    }
    if (matched.expired || Date.now() >= Date.parse(matched.expiresAt)) {
      return this.#errorJson(410, "VF_INVITE_EXPIRED", `req_${this.#nextSeq()}`);
    }

    const trimmedName = payload.displayName.trim();
    if (trimmedName.length === 0 || trimmedName.length > 100) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, [
        { field: "displayName", rule: "length" },
      ]);
    }
    if (payload.password.length < 12 || payload.password.length > 128) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`, [
        { field: "password", rule: "length" },
      ]);
    }

    if (this.#usersByEmail.has(matched.email)) {
      return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
    }

    const user = this.seedUser({
      email: matched.email,
      display_name: trimmedName,
      password: payload.password,
    });
    matched.accepted = true;
    this.seedMember(matched.workspaceId, user, matched.role, {
      invitedBy: this.#inviterForUser(matched.createdBy),
    });

    const session = this.#issueSession(user);
    const envelope: SessionResponseEnvelope = {
      statusCode: 201,
      message: "Created",
      data: session,
    };
    return this.#json(201, envelope);
  }

  #handleListMyInvites(authorization: string | null, searchParams: URLSearchParams): Response {
    const auth = this.#authenticate(authorization);
    if (auth instanceof Response) {
      return auth;
    }

    const page = Number(searchParams.get("page") ?? "1");
    const limit = Number(searchParams.get("limit") ?? "50");
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > 10000 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    ) {
      return this.#errorJson(400, "VF_VALIDATION_FAILED", `req_${this.#nextSeq()}`);
    }

    const nowMs = Date.now();
    const openInvites: IFakeInviteRecord[] = [];
    for (const invites of this.#invitesByWorkspace.values()) {
      for (const inv of invites) {
        const ws = this.#workspacesById.get(inv.workspaceId);
        if (
          inv.email === auth.email.toLowerCase() &&
          !inv.accepted &&
          !inv.cancelled &&
          !inv.expired &&
          nowMs < Date.parse(inv.expiresAt) &&
          ws?.status === "active"
        ) {
          openInvites.push(inv);
        }
      }
    }
    openInvites.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

    const totalItems = openInvites.length;
    const totalPages = Math.ceil(totalItems / limit);
    const start = (page - 1) * limit;
    const slice: MyInviteResponse[] = openInvites.slice(start, start + limit).map((inv) => {
      const ws = this.#workspacesById.get(inv.workspaceId);
      const inviter = this.#usersById.get(inv.createdBy);
      return {
        id: inv.id,
        workspaceName: ws?.name ?? "",
        inviterDisplayName: inviter !== undefined ? inviter.display_name : null,
        role: inv.role,
        expiresAt: inv.expiresAt,
      };
    });

    const envelope: MyInviteResponsePage = {
      statusCode: 200,
      message: "OK",
      data: slice,
      meta: { page, limit, totalItems, totalPages },
    };
    return this.#json(200, envelope);
  }

  #handleAcceptMyInvite(authorization: string | null, inviteId: string): Response {
    const auth = this.#authenticate(authorization);
    if (auth instanceof Response) {
      return auth;
    }

    if (!INVITE_ID_PATTERN.test(inviteId)) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }

    let matched: IFakeInviteRecord | undefined;
    for (const invites of this.#invitesByWorkspace.values()) {
      const found = invites.find((inv) => inv.id === inviteId);
      if (found !== undefined) {
        matched = found;
        break;
      }
    }

    if (
      matched === undefined ||
      matched.cancelled ||
      matched.accepted ||
      matched.email !== auth.email.toLowerCase()
    ) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }

    if (matched.expired || Date.now() >= Date.parse(matched.expiresAt)) {
      return this.#errorJson(410, "VF_INVITE_EXPIRED", `req_${this.#nextSeq()}`);
    }

    matched.accepted = true;
    this.seedMember(matched.workspaceId, auth, matched.role, {
      invitedBy: this.#inviterForUser(matched.createdBy),
    });

    const envelope: AcceptInviteResponseEnvelope = {
      statusCode: 200,
      message: "OK",
      data: {
        workspaceId: matched.workspaceId,
        role: matched.role,
      },
    };
    return this.#json(200, envelope);
  }

  #findDraftPolicy(workspaceId: string): IFakePolicyVersionRecord | undefined {
    return this.#policyVersions.find(
      (record) => record.workspaceId === workspaceId && record.status === "draft",
    );
  }

  #findActivePolicy(workspaceId: string): IFakePolicyVersionRecord | undefined {
    return this.#policyVersions.find(
      (record) => record.workspaceId === workspaceId && record.status === "published",
    );
  }

  #handleListRuleTemplates(
    authorization: string | null,
    searchParams: URLSearchParams,
  ): Response {
    const auth = this.#authenticate(authorization);
    if (auth instanceof Response) {
      return auth;
    }
    if (this.#nextRuleTemplatesFailure !== null) {
      const failure = this.#nextRuleTemplatesFailure;
      this.#nextRuleTemplatesFailure = null;
      return this.#errorJson(
        failure.status,
        failure.code,
        `req_${this.#nextSeq()}`,
        failure.details,
        failure.retryAfterSeconds,
      );
    }

    const page = parsePageParam(searchParams.get("page"), 1, 1, 10000);
    const limit = parsePageParam(searchParams.get("limit"), 50, 1, 100);
    const category = searchParams.get("category");
    if (
      page === null ||
      limit === null ||
      (category !== null && !isOneOf(TEMPLATE_CATEGORIES, category))
    ) {
      return this.#validationJson([]);
    }

    const filtered =
      category === null
        ? this.#ruleTemplates
        : this.#ruleTemplates.filter((template) => template.category === category);
    const start = (page - 1) * limit;
    const envelope: RuleTemplateResponsePage = {
      statusCode: 200,
      message: "Rule templates retrieved.",
      data: filtered.slice(start, start + limit),
      meta: {
        page,
        limit,
        totalItems: filtered.length,
        totalPages: Math.ceil(filtered.length / limit),
      },
    };
    return this.#json(200, envelope);
  }

  #handleGetActivePolicy(authorization: string | null, workspaceId: string): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }
    const active = this.#findActivePolicy(workspaceId);
    if (active === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    const envelope: PolicyVersionResponseEnvelope = {
      statusCode: 200,
      message: "Active policy retrieved.",
      data: toPolicyVersionResponse(active),
    };
    return this.#json(200, envelope);
  }

  #handleGetDraftPolicy(authorization: string | null, workspaceId: string): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }
    const draft = this.#findDraftPolicy(workspaceId);
    if (draft === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    const envelope: PolicyVersionResponseEnvelope = {
      statusCode: 200,
      message: "Draft policy retrieved.",
      data: toPolicyVersionResponse(draft),
    };
    return this.#json(200, envelope);
  }

  #handleCreateDraftPolicy(
    authorization: string | null,
    workspaceId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    if (this.#nextPolicyCreateFailure !== null) {
      const failure = this.#nextPolicyCreateFailure;
      this.#nextPolicyCreateFailure = null;
      return this.#errorJson(
        failure.status,
        failure.code,
        `req_${this.#nextSeq()}`,
        failure.details,
        failure.retryAfterSeconds,
      );
    }

    if (this.#findDraftPolicy(workspaceId) !== undefined) {
      return this.#errorJson(409, "VF_DRAFT_EXISTS", `req_${this.#nextSeq()}`);
    }

    const parsed = body !== undefined && body !== null ? parseJsonBody(body) : {};
    if (!isRecord(parsed)) {
      return this.#validationJson([]);
    }
    const fromVersionNo = parsed["fromVersionNo"];
    let sourceVersion: IFakePolicyVersionRecord | undefined;
    if (fromVersionNo !== undefined) {
      if (typeof fromVersionNo !== "number" || !Number.isInteger(fromVersionNo) || fromVersionNo < 1) {
        return this.#validationJson([{ field: "fromVersionNo", rule: "min" }]);
      }
      sourceVersion = this.#policyVersions.find(
        (record) => record.workspaceId === workspaceId && record.versionNo === fromVersionNo,
      );
      if (sourceVersion === undefined) {
        return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
      }
      if (sourceVersion.status === "draft" || sourceVersion.status === "discarded") {
        return this.#errorJson(409, "VF_CONFLICT", `req_${this.#nextSeq()}`);
      }
    } else {
      sourceVersion = this.#findActivePolicy(workspaceId);
    }

    const existing = this.#policyVersions.filter((record) => record.workspaceId === workspaceId);
    const nextVersionNo = existing.reduce((max, record) => Math.max(max, record.versionNo), 0) + 1;
    const now = new Date(Date.UTC(2026, 10, 1, 12, 0, this.#policyVersions.length)).toISOString();
    const draft: IFakePolicyVersionRecord = {
      id: `pol_00000000-0000-4000-8000-${String(this.#policyVersions.length + 1).padStart(12, "0")}`,
      workspaceId,
      versionNo: nextVersionNo,
      status: "draft",
      version: 1,
      basedOnVersionNo: sourceVersion?.versionNo ?? null,
      changeNote: null,
      validatedAt: null,
      publishedAt: null,
      publishedBy: null,
      createdAt: now,
      updatedAt: now,
      rules: sourceVersion ? sourceVersion.rules.map((rule) => ({ ...rule })) : [],
    };
    this.#policyVersions.push(draft);

    const envelope: PolicyVersionResponseEnvelope = {
      statusCode: 201,
      message: "Draft policy created.",
      data: toPolicyVersionResponse(draft),
    };
    return this.#json(201, envelope);
  }

  #handleUpdateDraftPolicy(
    authorization: string | null,
    workspaceId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    if (this.#nextPolicySaveFailure !== null) {
      const failure = this.#nextPolicySaveFailure;
      this.#nextPolicySaveFailure = null;
      return this.#errorJson(
        failure.status,
        failure.code,
        `req_${this.#nextSeq()}`,
        failure.details,
        failure.retryAfterSeconds,
      );
    }

    const draft = this.#findDraftPolicy(workspaceId);
    if (draft === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }

    const parsed = parseJsonBody(body);
    if (!isRecord(parsed)) {
      return this.#validationJson([]);
    }
    const version = parsed["version"];
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
      return this.#validationJson([{ field: "version", rule: "min" }]);
    }
    if (version !== draft.version) {
      return this.#errorJson(409, "VF_VERSION_CONFLICT", `req_${this.#nextSeq()}`);
    }

    const readResult = readUpdateDraftRules(parsed["rules"]);
    if ("details" in readResult) {
      return this.#validationJson(readResult.details);
    }

    draft.rules = readResult.rules;
    draft.version += 1;
    draft.validatedAt = null;
    draft.updatedAt = new Date(Date.UTC(2026, 10, 1, 12, 5, draft.version)).toISOString();

    const envelope: PolicyVersionResponseEnvelope = {
      statusCode: 200,
      message: "Draft policy updated.",
      data: toPolicyVersionResponse(draft),
    };
    return this.#json(200, envelope);
  }

  #handleDiscardDraftPolicy(authorization: string | null, workspaceId: string): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    const draft = this.#findDraftPolicy(workspaceId);
    if (draft === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    draft.status = "discarded";
    draft.updatedAt = new Date(Date.UTC(2026, 10, 1, 12, 10, draft.version)).toISOString();

    const envelope: MessageResponse = {
      statusCode: 200,
      message: "Draft policy discarded.",
    };
    return this.#json(200, envelope);
  }

  #handleValidateDraftPolicy(authorization: string | null, workspaceId: string): Response {
    const refused = this.#refuseUnlessAgentManager(authorization, workspaceId);
    if (refused !== null) {
      return refused;
    }
    const draft = this.#findDraftPolicy(workspaceId);
    if (draft === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }

    const outcome = this.#nextPolicyValidation;
    this.#nextPolicyValidation = null;
    if (outcome !== null && "status" in outcome) {
      return this.#errorJson(
        outcome.status,
        outcome.code,
        `req_${this.#nextSeq()}`,
        outcome.details,
        outcome.retryAfterSeconds,
      );
    }

    if (!draft.rules.some((rule) => rule.isEnabled)) {
      return this.#errorJson(422, "VF_RULE_INVALID", `req_${this.#nextSeq()}`, [
        { field: "rules", rule: "required" },
      ]);
    }

    const validatedAt = new Date(Date.UTC(2026, 10, 1, 12, 15, draft.version)).toISOString();
    draft.validatedAt = validatedAt;
    draft.updatedAt = validatedAt;

    const envelope: DraftValidationResponseEnvelope = {
      statusCode: 200,
      message: "Draft policy validated.",
      data: {
        versionNo: draft.versionNo,
        version: draft.version,
        validatedAt,
        warnings: outcome !== null ? [...outcome.warnings] : [],
      },
    };
    return this.#json(200, envelope);
  }

  #handlePublishDraftPolicy(
    authorization: string | null,
    workspaceId: string,
    body: BodyInit | null | undefined,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }
    if (ctx.member.role !== "owner" && ctx.member.role !== "admin") {
      return this.#errorJson(403, "VF_FORBIDDEN", `req_${this.#nextSeq()}`);
    }
    if (this.#nextPolicyPublishFailure !== null) {
      const failure = this.#nextPolicyPublishFailure;
      this.#nextPolicyPublishFailure = null;
      return this.#errorJson(
        failure.status,
        failure.code,
        `req_${this.#nextSeq()}`,
        failure.details,
        failure.retryAfterSeconds,
      );
    }

    const draft = this.#findDraftPolicy(workspaceId);
    if (draft === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }

    const parsed = parseJsonBody(body);
    if (!isRecord(parsed)) {
      return this.#validationJson([]);
    }
    const version = parsed["version"];
    const changeNote = parsed["changeNote"];
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
      return this.#validationJson([{ field: "version", rule: "min" }]);
    }
    if (
      typeof changeNote !== "string" ||
      changeNote.length < 1 ||
      changeNote.length > 1000
    ) {
      return this.#validationJson([{ field: "changeNote", rule: "length" }]);
    }
    if (version !== draft.version) {
      return this.#errorJson(409, "VF_VERSION_CONFLICT", `req_${this.#nextSeq()}`);
    }
    if (draft.validatedAt === null) {
      return this.#errorJson(422, "VF_DRAFT_NOT_VALIDATED", `req_${this.#nextSeq()}`);
    }

    const previousActive = this.#findActivePolicy(workspaceId);
    if (previousActive !== undefined) {
      previousActive.status = "superseded";
      previousActive.updatedAt = new Date(Date.UTC(2026, 10, 1, 12, 20, 0)).toISOString();
    }

    const publishedAt = new Date(Date.UTC(2026, 10, 1, 12, 20, draft.version)).toISOString();
    draft.status = "published";
    draft.changeNote = changeNote;
    draft.publishedAt = publishedAt;
    draft.publishedBy = ctx.user.id;
    draft.updatedAt = publishedAt;

    const envelope: PolicyVersionResponseEnvelope = {
      statusCode: 200,
      message: "Draft policy published.",
      data: toPolicyVersionResponse(draft),
    };
    return this.#json(200, envelope);
  }

  #handleListPolicyVersions(
    authorization: string | null,
    workspaceId: string,
    searchParams: URLSearchParams,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }
    const page = parsePageParam(searchParams.get("page"), 1, 1, 10000);
    const limit = parsePageParam(searchParams.get("limit"), 20, 1, 100);
    if (page === null || limit === null) {
      return this.#validationJson([]);
    }

    const versions = this.#policyVersions
      .filter((record) => record.workspaceId === workspaceId)
      .sort((a, b) => b.versionNo - a.versionNo)
      .map(toPolicyVersionSummaryResponse);
    const start = (page - 1) * limit;
    const envelope: PolicyVersionSummaryResponsePage = {
      statusCode: 200,
      message: "Policy versions retrieved.",
      data: versions.slice(start, start + limit),
      meta: {
        page,
        limit,
        totalItems: versions.length,
        totalPages: Math.ceil(versions.length / limit),
      },
    };
    return this.#json(200, envelope);
  }

  #handleGetPolicyVersion(
    authorization: string | null,
    workspaceId: string,
    rawVersionNo: string,
  ): Response {
    const ctx = this.#authorizeWorkspace(authorization, workspaceId);
    if (ctx instanceof Response) {
      return ctx;
    }
    const versionNo = Number(rawVersionNo);
    if (!Number.isInteger(versionNo) || versionNo < 1) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    const record = this.#policyVersions.find(
      (item) => item.workspaceId === workspaceId && item.versionNo === versionNo,
    );
    if (record === undefined) {
      return this.#errorJson(404, "VF_NOT_FOUND", `req_${this.#nextSeq()}`);
    }
    const envelope: PolicyVersionResponseEnvelope = {
      statusCode: 200,
      message: "Policy version retrieved.",
      data: toPolicyVersionResponse(record),
    };
    return this.#json(200, envelope);
  }

  #nextSeq(): string {
    this.#sequence += 1;
    return String(this.#sequence);
  }
}
