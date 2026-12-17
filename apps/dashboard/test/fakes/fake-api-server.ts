import type { components } from "../../src/shared/api-client/schema.gen.ts";

type CompleteSignUpRequest = components["schemas"]["CompleteSignUpRequest"];
type ErrorCode = components["schemas"]["ErrorBody"]["code"];
type ErrorDetail = components["schemas"]["ErrorDetailResponse"];
type ErrorResponse = components["schemas"]["ErrorResponse"];
type MeResponseEnvelope = components["schemas"]["MeResponseEnvelope"];
type MeWorkspace = components["schemas"]["MeWorkspace"];
type MessageResponse = components["schemas"]["MessageResponse"];
type SessionResponse = components["schemas"]["SessionResponse"];
type SessionResponseEnvelope = components["schemas"]["SessionResponseEnvelope"];
type SignInRequest = components["schemas"]["SignInRequest"];
type StartSignUpRequest = components["schemas"]["StartSignUpRequest"];

export interface FakeUserRecord {
  readonly id: string;
  readonly email: string;
  readonly display_name: string;
  readonly password: string;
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

export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly credentials: RequestCredentials | undefined;
  readonly authorization: string | null;
  readonly contentType: string | null;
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

/**
 * In-memory fake of S4 control-plane auth and /me endpoints for dashboard flow tests.
 * Simulates shared cookie jar, refresh rotation, reuse detection, delays, and 415/423/429 rules.
 */
export class FakeApiServer {
  readonly #baseUrl: string;
  readonly #delayMs: number;
  readonly #usersByEmail = new Map<string, FakeUserRecord>();
  readonly #usersById = new Map<string, FakeUserRecord>();
  readonly #signUpTokens = new Map<string, { email: string; used: boolean }>();
  readonly #inbox: FakeInboxMessage[] = [];
  readonly #usedRefreshTokens = new Set<string>();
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
      email: normalizedEmail,
      display_name: options.display_name ?? "Ada Lovelace",
      password: options.password ?? "correct-horse-battery-staple",
      email_verified_at: "2026-12-10T00:00:00.000Z",
      workspaces: options.workspaces ?? [],
    };
    this.#usersByEmail.set(normalizedEmail, record);
    this.#usersById.set(record.id, record);
    return record;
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

    this.#requests.push({
      method,
      path: url.pathname,
      credentials,
      authorization,
      contentType,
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

    const body: MessageResponse = {
      statusCode: 200,
      message: "Signed out",
    };
    return this.#json(200, body);
  }

  #handleMe(authorization: string | null): Response {
    if (authorization === null || !authorization.startsWith("Bearer ")) {
      return this.#errorJson(401, "VF_UNAUTHENTICATED", `req_${this.#nextSeq()}`);
    }

    const token = authorization.slice("Bearer ".length);
    if (this.#activeSession === null || this.#activeSession.accessToken !== token) {
      return this.#errorJson(401, "VF_UNAUTHENTICATED", `req_${this.#nextSeq()}`);
    }

    if (this.#activeSession.expiredAccess) {
      return this.#errorJson(401, "VF_TOKEN_EXPIRED", `req_${this.#nextSeq()}`);
    }

    const user = this.#usersById.get(this.#activeSession.userId);
    if (user === undefined) {
      return this.#errorJson(401, "VF_UNAUTHENTICATED", `req_${this.#nextSeq()}`);
    }

    const body: MeResponseEnvelope = {
      statusCode: 200,
      message: "OK",
      data: {
        user: {
          id: user.id,
          email: user.email,
          displayName: user.display_name,
        },
        workspaces: [...user.workspaces],
      },
    };
    return this.#json(200, body);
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

  #nextSeq(): string {
    this.#sequence += 1;
    return String(this.#sequence);
  }
}
