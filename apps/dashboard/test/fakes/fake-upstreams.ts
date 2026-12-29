import type { components } from "../../src/shared/api-client/schema.gen.ts";

type ErrorDetail = components["schemas"]["ErrorDetailResponse"];
type UpstreamDetailResponse = components["schemas"]["UpstreamDetailResponse"];
type UpstreamResponse = components["schemas"]["UpstreamResponse"];

export type UpstreamKind = UpstreamResponse["kind"];
export type UpstreamAuthType = UpstreamResponse["authType"];
type UpstreamProvider = NonNullable<UpstreamResponse["provider"]>;
type UpstreamTransport = NonNullable<UpstreamResponse["transport"]>;

export type FakeUpstreamRecord = UpstreamDetailResponse & {
  readonly workspaceId: string;
  archivedAt: string | null;
};

export type SeedUpstreamOptions = Partial<UpstreamDetailResponse> & {
  readonly archivedAt?: string | null;
};

export const UPSTREAM_KINDS: readonly UpstreamKind[] = ["mcp_remote", "mcp_local", "llm_provider"];
const AUTH_TYPES: readonly UpstreamAuthType[] = ["none", "bearer", "custom_header", "basic"];
const PROVIDERS: readonly UpstreamProvider[] = ["openai", "anthropic", "gemini"];
const REMOTE_TRANSPORTS: readonly UpstreamTransport[] = ["streamable_http", "sse"];
const NAME_PATTERN = /^[a-z0-9_-]{2,50}$/;
const HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const FORBIDDEN_HEADER_PATTERN =
  /^(host|cookie|content-length|transfer-encoding|connection|upgrade|te|trailer|proxy-.*|keep-alive|expect|content-type|content-encoding|mcp-session-id|mcp-protocol-version|forwarded|x-forwarded-.*|x-real-ip|accept|accept-encoding|user-agent|x-vetoflux-.*|x-vf-.*)$/i;
const PRIVATE_HOST_PATTERN =
  /^(localhost|.*\.localhost|.*\.internal|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|\[::1\])$/;
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;
const HINT_MIN_LENGTH = 16;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf<TValue extends string>(
  values: readonly TValue[],
  value: unknown,
): value is TValue {
  return values.some((allowed) => allowed === value);
}

function baseUrlRule(raw: string): string | null {
  if (raw.length > 2048) {
    return "maxLength";
  }
  if (!URL.canParse(raw)) {
    return "format";
  }
  const url = new URL(raw);
  if (url.protocol !== "https:") {
    return "https_only";
  }
  if (url.username !== "" || url.password !== "" || raw.includes("#") || raw.includes("?")) {
    return "not_allowed";
  }
  return PRIVATE_HOST_PATTERN.test(url.hostname) ? "private_address" : null;
}

function headerNameRule(raw: string): string | null {
  if (raw.length < 1 || raw.length > 64) {
    return "length";
  }
  if (!HEADER_NAME_PATTERN.test(raw)) {
    return "pattern";
  }
  return FORBIDDEN_HEADER_PATTERN.test(raw) ? "forbidden_header" : null;
}

function valueRule(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return "required";
  }
  if (raw.length > 4096) {
    return "maxLength";
  }
  if (raw.length < 1) {
    return "length";
  }
  if (!PRINTABLE_ASCII.test(raw)) {
    return "printable_ascii";
  }
  return raw.trim() === raw ? null : "not_allowed";
}

/** The first rule a credential breaks, with the field names of the API; empty when it is fine. */
export function credentialDetails(authType: UpstreamAuthType, credential: unknown): ErrorDetail[] {
  if (authType === "none") {
    return credential === undefined ? [] : [{ field: "credential", rule: "not_allowed" }];
  }
  if (!isRecord(credential)) {
    return [{ field: "credential", rule: "required" }];
  }
  const wanted = authType === "basic" ? ["username", "password"] : ["secret"];
  for (const part of wanted) {
    const rule = valueRule(credential[part]);
    if (rule !== null) {
      return [{ field: `credential.${part}`, rule }];
    }
  }
  const extra = Object.keys(credential).find((part) => !wanted.includes(part));
  return extra === undefined ? [] : [{ field: `credential.${extra}`, rule: "not_allowed" }];
}

export function credentialHint(credential: unknown): string | null {
  if (!isRecord(credential)) {
    return null;
  }
  const value = credential["secret"] ?? credential["password"];
  return typeof value === "string" && value.length >= HINT_MIN_LENGTH ? value.slice(-4) : "";
}

/** How the credential is sent: the part that add, test and rotate have in common. */
export function authDetails(body: Record<string, unknown>): ErrorDetail[] {
  const { authType, authHeaderName, credential } = body;
  if (!isOneOf(AUTH_TYPES, authType)) {
    return [{ field: "authType", rule: "isIn" }];
  }
  if (typeof authHeaderName === "string") {
    const rule = headerNameRule(authHeaderName);
    if (rule !== null) {
      return [{ field: "authHeaderName", rule }];
    }
  }
  if (authType === "custom_header" && authHeaderName === undefined) {
    return [{ field: "authHeaderName", rule: "required" }];
  }
  if (authType !== "custom_header" && authHeaderName !== undefined) {
    return [{ field: "authHeaderName", rule: "not_allowed" }];
  }
  return credentialDetails(authType, credential);
}

export function baseUrlDetails(baseUrl: unknown): ErrorDetail[] {
  const rule = typeof baseUrl === "string" ? baseUrlRule(baseUrl) : "required";
  return rule === null ? [] : [{ field: "baseUrl", rule }];
}

function shapeDetails(body: Record<string, unknown>): ErrorDetail[] {
  const { kind, provider, baseUrl, transport, authType } = body;
  if (kind === "mcp_local") {
    if (baseUrl !== undefined) {
      return [{ field: "baseUrl", rule: "not_allowed" }];
    }
    if (transport !== "stdio") {
      return [{ field: "transport", rule: "one_of" }];
    }
    return authType === "none" ? [] : [{ field: "authType", rule: "one_of" }];
  }
  if (kind === "llm_provider") {
    if (!isOneOf(PROVIDERS, provider)) {
      return [{ field: "provider", rule: "required" }];
    }
    return transport === undefined ? [] : [{ field: "transport", rule: "not_allowed" }];
  }
  if (!isOneOf(REMOTE_TRANSPORTS, transport)) {
    return [{ field: "transport", rule: "one_of" }];
  }
  return provider === undefined ? [] : [{ field: "provider", rule: "not_allowed" }];
}

export function addUpstreamDetails(body: Record<string, unknown>): ErrorDetail[] {
  if (typeof body["name"] !== "string" || !NAME_PATTERN.test(body["name"])) {
    return [{ field: "name", rule: "pattern" }];
  }
  if (!isOneOf(UPSTREAM_KINDS, body["kind"])) {
    return [{ field: "kind", rule: "isIn" }];
  }
  const urlDetails = body["kind"] === "mcp_local" ? [] : baseUrlDetails(body["baseUrl"]);
  return [...urlDetails, ...authDetails(body), ...shapeDetails(body)].slice(0, 1);
}

export function testConnectionDetails(body: Record<string, unknown>): ErrorDetail[] {
  if (body["kind"] !== "mcp_remote") {
    return [{ field: "kind", rule: "isIn" }];
  }
  return [...baseUrlDetails(body["baseUrl"]), ...authDetails(body), ...shapeDetails(body)].slice(
    0,
    1,
  );
}

export function newUpstreamRecord(
  workspaceId: string,
  createdAt: string,
  options: SeedUpstreamOptions,
): FakeUpstreamRecord {
  return {
    id: `up_${crypto.randomUUID()}`,
    name: "acme-commerce",
    kind: "mcp_remote",
    provider: null,
    baseUrl: "https://mcp.acmepay.in/commerce",
    transport: "streamable_http",
    authType: "bearer",
    authHeaderName: null,
    status: "active",
    lastSyncedAt: null,
    credentialVersion: 1,
    credentialHint: "9f3a",
    grantedAgents: [],
    createdAt,
    updatedAt: createdAt,
    version: 1,
    archivedAt: null,
    ...options,
    workspaceId,
  };
}

/** The settings of an add request, once `addUpstreamDetails` found nothing wrong. */
export function upstreamSettingsFrom(body: Record<string, unknown>): SeedUpstreamOptions {
  const { name, kind, provider, baseUrl, transport, authType, authHeaderName, credential } = body;
  return {
    ...(typeof name === "string" ? { name } : {}),
    ...(isOneOf(UPSTREAM_KINDS, kind) ? { kind } : {}),
    provider: isOneOf(PROVIDERS, provider) ? provider : null,
    baseUrl: typeof baseUrl === "string" ? baseUrl : null,
    transport: isOneOf([...REMOTE_TRANSPORTS, "stdio"], transport) ? transport : null,
    ...(isOneOf(AUTH_TYPES, authType) ? { authType } : {}),
    authHeaderName: typeof authHeaderName === "string" ? authHeaderName : null,
    credentialVersion: credential === undefined ? null : 1,
    credentialHint: credentialHint(credential),
  };
}

export function toUpstreamResponse(upstream: FakeUpstreamRecord): UpstreamResponse {
  return {
    id: upstream.id,
    name: upstream.name,
    kind: upstream.kind,
    provider: upstream.provider,
    baseUrl: upstream.baseUrl,
    transport: upstream.transport,
    authType: upstream.authType,
    authHeaderName: upstream.authHeaderName,
    status: upstream.status,
    lastSyncedAt: upstream.lastSyncedAt,
    credentialVersion: upstream.credentialVersion,
    credentialHint: upstream.credentialHint,
    createdAt: upstream.createdAt,
    updatedAt: upstream.updatedAt,
    version: upstream.version,
  };
}
