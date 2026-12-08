import { Inject, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { DomainError, isDomainError } from "@vetoflux/errors";
import { ALLOW_UNVERIFIED_KEY } from "../decorators/allow-unverified.decorator.ts";
import { IS_PUBLIC_KEY } from "../decorators/public.decorator.ts";

/** Who made the request, once the bearer token is accepted. */
export interface Principal {
  userId: string;
  /** False until the user verifies their email; such a session is restricted (s4-sign-in §3.10). */
  emailVerified: boolean;
}

/** Turns a bearer token into a Principal, or rejects with VF_UNAUTHENTICATED / VF_TOKEN_EXPIRED. */
export interface RequestAuthenticator {
  authenticate(token: string): Promise<Principal>;
}

export const REQUEST_AUTHENTICATOR = Symbol("RequestAuthenticator");

interface AuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  principal?: Principal;
}

// RFC 6750 §2.1: "Bearer", one space, then a b64token. The scheme is case-insensitive (RFC 7235).
const BEARER_HEADER = /^Bearer ([A-Za-z0-9\-._~+/]+=*)$/i;

// The only authenticator failures a client may see; anything else becomes VF_UNAUTHENTICATED.
const PASS_THROUGH_CODES: ReadonlySet<string> = new Set(["VF_UNAUTHENTICATED", "VF_TOKEN_EXPIRED"]);

/**
 * Global guard, deny by default: every route needs a valid bearer token unless it is marked
 * @Public(). See docs/specs/s4-foundation.md §4.8.
 */
export class AuthenticationGuard implements CanActivate {
  readonly #reflector: Reflector;
  readonly #authenticator: RequestAuthenticator;

  constructor(
    @Inject(Reflector) reflector: Reflector,
    @Inject(REQUEST_AUTHENTICATOR) authenticator: RequestAuthenticator,
  ) {
    this.#reflector = reflector;
    this.#authenticator = authenticator;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.#reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic === true) {
      return true;
    }
    // Security: only HTTP is authenticated here, so any other context is refused, not let through.
    if (context.getType() !== "http") {
      throw unauthenticated();
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = readBearerToken(request.headers["authorization"]);
    if (token === undefined) {
      throw unauthenticated();
    }

    const principal = await this.#authenticate(token);
    const allowsUnverified = this.#reflector.getAllAndOverride<boolean | undefined>(
      ALLOW_UNVERIFIED_KEY,
      [context.getHandler(), context.getClass()],
    );
    // Security: deny by default, like @Public: an unmarked route refuses an unverified user, so a
    // route added later without thought stays closed to them. See s4-sign-in.md §3.10.
    if (!principal.emailVerified && allowsUnverified !== true) {
      throw new DomainError("VF_EMAIL_NOT_VERIFIED", "Please verify your email address first.");
    }
    request.principal = principal;
    return true;
  }

  async #authenticate(token: string): Promise<Principal> {
    let principal: unknown;
    try {
      principal = await this.#authenticator.authenticate(token);
    } catch (error) {
      if (isDomainError(error) && PASS_THROUGH_CODES.has(error.code)) {
        throw error;
      }
      // Security: any other failure (a bug, a database error) denies. It must never allow,
      // and its message must never reach the client.
      throw unauthenticated(error);
    }
    // Security: a buggy authenticator that resolves without a user ID denies too.
    if (!hasUserId(principal)) {
      throw unauthenticated();
    }
    // Security: only an exact `true` counts as verified, so a missing or malformed value denies.
    const emailVerified = "emailVerified" in principal && principal.emailVerified === true;
    return { userId: principal.userId, emailVerified };
  }
}

function readBearerToken(header: string | string[] | undefined): string | undefined {
  // An array means the header was sent more than once: ambiguous, so refused.
  if (typeof header !== "string") {
    return undefined;
  }
  return BEARER_HEADER.exec(header)?.[1];
}

function hasUserId(value: unknown): value is { userId: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "userId" in value &&
    typeof value.userId === "string" &&
    value.userId !== ""
  );
}

function unauthenticated(cause?: unknown): DomainError {
  return new DomainError("VF_UNAUTHENTICATED", "Authentication required", { cause });
}
