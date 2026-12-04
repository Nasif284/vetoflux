import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { DomainError } from "@vetoflux/errors";
import type { FastifyRequest } from "fastify";
import type { AuthenticateAccessToken } from "../modules/identity/index.ts";
import { AUTHENTICATE_ACCESS_TOKEN } from "./auth.tokens.ts";
import { rememberSignedInUser } from "./request-auth.ts";
import { readRouteRule } from "./route-rule.ts";

// "Bearer", any case, one space, then one token with no spaces (RFC 6750 §2.1).
const BEARER = /^Bearer ([^\s]+)$/i;

/**
 * The first global guard: deny by default. Every route needs a valid access token unless it is
 * marked @Public(). A route with no auth rule (or two) is refused here too, in case the
 * start-up check was ever skipped.
 *
 * The token is read from `Authorization: Bearer` only, never from a cookie: the browser sends
 * cookies by itself, so a cookie-based check would let other sites act as the user (CSRF).
 */
@Injectable()
export class AccessTokenGuard implements CanActivate {
  readonly #reflector: Reflector;
  readonly #authenticate: AuthenticateAccessToken;

  constructor(
    @Inject(Reflector) reflector: Reflector,
    @Inject(AUTHENTICATE_ACCESS_TOKEN) authenticate: AuthenticateAccessToken,
  ) {
    this.#reflector = reflector;
    this.#authenticate = authenticate;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = readRouteRule(this.#reflector, context.getHandler(), context.getClass());
    if (rule.kind === "public") {
      return true;
    }
    if (rule.kind === "none" || rule.kind === "conflict") {
      throw new DomainError("VF_INTERNAL_ERROR", "route has no single auth rule");
    }

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const accessToken = bearerToken(request.headers.authorization);
    if (accessToken === null) {
      throw new DomainError("VF_UNAUTHENTICATED", "sign-in required");
    }
    // Throws VF_UNAUTHENTICATED or VF_TOKEN_EXPIRED; any other error also stops the request.
    const { userId } = await this.#authenticate.execute({ accessToken });
    rememberSignedInUser(request, { userId });
    return true;
  }
}

function bearerToken(header: string | undefined): string | null {
  const match = header === undefined ? null : BEARER.exec(header);
  return match?.[1] ?? null;
}
