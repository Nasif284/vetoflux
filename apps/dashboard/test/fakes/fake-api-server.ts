import type { components } from "../../src/shared/api-client/schema.gen.ts";

type AcceptInviteRequest = components["schemas"]["AcceptInviteRequest"];
type AcceptInviteResponseEnvelope = components["schemas"]["AcceptInviteResponseEnvelope"];
type ChangeMemberRoleRequest = components["schemas"]["ChangeMemberRoleRequest"];
type CompleteSignUpRequest = components["schemas"]["CompleteSignUpRequest"];
type CreateInviteRequest = components["schemas"]["CreateInviteRequest"];
type CreateWorkspaceRequest = components["schemas"]["CreateWorkspaceRequest"];
type ErrorCode = components["schemas"]["ErrorBody"]["code"];
type ErrorDetail = components["schemas"]["ErrorDetailResponse"];
type ErrorResponse = components["schemas"]["ErrorResponse"];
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
type SessionResponse = components["schemas"]["SessionResponse"];
type SessionResponseEnvelope = components["schemas"]["SessionResponseEnvelope"];
type SignInRequest = components["schemas"]["SignInRequest"];
type StartSignUpRequest = components["schemas"]["StartSignUpRequest"];
type WorkspaceResponse = components["schemas"]["WorkspaceResponse"];
type WorkspaceResponseEnvelope = components["schemas"]["WorkspaceResponseEnvelope"];

type WorkspaceRole = MeWorkspace["role"];
type InviteRole = CreateInviteRequest["role"];
type WorkspaceStatus = WorkspaceResponse["status"];

export interface FakeUserRecord {
  readonly id: string;
  readonly email: string;
  readonly display_name: string;
  password: string;
  readonly email_verified_at: string;
  readonly workspaces: readonly MeWorkspace[];
}

export interface SeedUserOptions {
  readonly id?: string;
  readonly email: string;
  readonly display_name?: string;
  readonly password?: string;
  readonly workspaces?: readonly MeWorkspace[];
}

export interface FakeWorkspaceRecord {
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

export interface FakeMemberRecord {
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

export interface FakeInviteRecord {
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

export interface SeedWorkspaceOptions {
  readonly id?: string;
  readonly slug: string;
  readonly name: string;
  readonly timeZone?: string;
  readonly status?: WorkspaceStatus;
  readonly owner?: FakeUserRecord;
}

export interface SeedMemberOptions {
  readonly id?: string;
  readonly joinedAt?: string;
  readonly version?: number;
  readonly invitedBy?: MemberInviterResponse | null;
}

export interface SeedInviteOptions {
  readonly id?: string;
  readonly email: string;
  readonly role?: InviteRole;
  readonly createdBy?: string;
  readonly expiresAt?: string;
  readonly expired?: boolean;
  readonly token?: string;
}

export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly credentials: RequestCredentials | undefined;
  readonly authorization: string | null;
  readonly contentType: string | null;
  readonly idempotencyKey: string | null;
  readonly body: unknown;
  readonly windowHash: string | null;
}

export interface FakeInboxMessage {
  readonly email: string;
  readonly token: string;
  readonly link: string;
}

export interface FakeApiServerOptions {
  readonly baseUrl?: string;
  readonly delayMs?: number;
}

interface ActiveSession {
  readonly userId: string;
  readonly accessToken: string;
  readonly refreshToken: string;
  expiredAccess: boolean;
}

interface NextFailure {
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
const WORKSPACE_ROLES: readonly WorkspaceRole[] = ["owner", "admin", "approver", "viewer"];
const INVITE_ROLES: readonly InviteRole[] = ["admin", "approver", "viewer"];
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function isWorkspaceRole(value: unknown): value is WorkspaceRole {
  return typeof value === "string" && WORKSPACE_ROLES.some((role) => role === value);
}

function isInviteRole(value: unknown): value is InviteRole {
  return typeof value === "string" && INVITE_ROLES.some((role) => role === value);
}

function parsePageParam(raw: string | null, defaultValue: number, min: number, max: number): number | null {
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
  readonly #usersByEmail = new Map<string, FakeUserRecord>();
  readonly #usersById = new Map<string, FakeUserRecord>();
  readonly #signUpTokens = new Map<string, { email: string; used: boolean }>();
  readonly #resetTokens = new Map<string, { email: string; used: boolean }>();
  readonly #workspacesById = new Map<string, FakeWorkspaceRecord>();
  readonly #membersByWorkspace = new Map<string, FakeMemberRecord[]>();
  readonly #invitesByWorkspace = new Map<string, FakeInviteRecord[]>();
  readonly #idempotencyResponses = new Map<string, { status: number; body: unknown }>();
  readonly #inbox: FakeInboxMessage[] = [];
  readonly #usedRefreshTokens = new Set<string>();
  readonly #validAccessTokens = new Set<string>();
  readonly #lockedEmails = new Map<string, number>();
  readonly #requests: RecordedRequest[] = [];

  #activeSession: ActiveSession | null = null;
  #cookieRefreshToken: string | null = null;
  #unreachable = false;
  #rateLimitSeconds: number | null = null;
  #nextFailure: NextFailure | null = null;
  #sequence = 0;

  constructor(options: FakeApiServerOptions = {}) {
    this.#baseUrl = options.baseUrl ?? "http://localhost:3000";
    this.#delayMs = options.delayMs ?? 10;
  }

  get requests(): readonly RecordedRequest[] {
    return this.#requests;
  }

  get inbox(): readonly FakeInboxMessage[] {
    return this.#inbox;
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

  seedUser(options: SeedUserOptions): FakeUserRecord {
    const normalizedEmail = options.email.toLowerCase();
    const record: FakeUserRecord = {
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

  seedWorkspace(options: SeedWorkspaceOptions): FakeWorkspaceRecord {
    const record: FakeWorkspaceRecord = {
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
    user: FakeUserRecord,
    role: WorkspaceRole,
    options: SeedMemberOptions = {},
  ): FakeMemberRecord {
    const members = this.#membersByWorkspace.get(workspaceId) ?? [];
    const existing = members.find((m) => m.userId === user.id);
    if (existing !== undefined) {
      existing.role = role;
      return existing;
    }
    const member: FakeMemberRecord = {
      id: options.id ?? `mem_${crypto.randomUUID()}`,
      workspaceId,
      userId: user.id,
      email: user.email,
      displayName: user.display_name,
      role,
      version: options.version ?? 1,
      joinedAt: options.joinedAt ?? new Date(Date.UTC(2026, 11, 10, 0, members.length)).toISOString(),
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

  seedInvite(workspaceId: string, options: SeedInviteOptions): FakeInviteRecord {
    const invites = this.#invitesByWorkspace.get(workspaceId) ?? [];
    const now = Date.now();
    const token = options.token ?? `invtok_${this.#nextSeq()}`;
    const invite: FakeInviteRecord = {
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

  getWorkspace(workspaceId: string): FakeWorkspaceRecord | undefined {
    return this.#workspacesById.get(workspaceId);
  }

  seedSession(user: FakeUserRecord): { accessToken: string; refreshToken: string } {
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

  #authenticate(authorization: string | null): FakeUserRecord | Response {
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
    | { readonly user: FakeUserRecord; readonly workspace: FakeWorkspaceRecord; readonly member: FakeMemberRecord }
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
    let matched: FakeInviteRecord | undefined;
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

  #issueSession(user: FakeUserRecord): SessionResponse {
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

  #findInviteByToken(token: string): FakeInviteRecord | undefined {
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
    const openInvites: FakeInviteRecord[] = [];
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

    let matched: FakeInviteRecord | undefined;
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

  #nextSeq(): string {
    this.#sequence += 1;
    return String(this.#sequence);
  }
}
