import { ErrorRules } from "@vetoflux/errors";
import { UpstreamsErrors } from "../errors/upstreams.errors.ts";

const MAX_LENGTH = 64;
// An RFC 9110 token: the only characters a header name may hold.
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

// Security: headers that change how S1 frames or routes the request, or that S1 sets itself.
const FORBIDDEN_NAMES: ReadonlySet<string> = new Set([
  "host",
  "content-length",
  "transfer-encoding",
  "connection",
  "upgrade",
  "te",
  "trailer",
  "cookie",
  "proxy-authorization",
  "proxy-connection",
  "keep-alive",
  "expect",
  "content-type",
  "content-encoding",
  "mcp-session-id",
  "mcp-protocol-version",
  "forwarded",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-real-ip",
]);
const FORBIDDEN_PREFIXES = ["x-vetoflux-", "x-vf-"] as const;

export class AuthHeaderName {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): AuthHeaderName {
    if (raw.length < 1 || raw.length > MAX_LENGTH) {
      throw UpstreamsErrors.authHeaderNameInvalid(ErrorRules.LENGTH);
    }
    if (!TOKEN.test(raw)) {
      throw UpstreamsErrors.authHeaderNameInvalid(ErrorRules.PATTERN);
    }
    const lower = raw.toLowerCase();
    if (FORBIDDEN_NAMES.has(lower) || FORBIDDEN_PREFIXES.some((p) => lower.startsWith(p))) {
      throw UpstreamsErrors.authHeaderNameInvalid(ErrorRules.FORBIDDEN_HEADER);
    }
    return new AuthHeaderName(raw);
  }

  equals(other: AuthHeaderName): boolean {
    return this.value === other.value;
  }
}
