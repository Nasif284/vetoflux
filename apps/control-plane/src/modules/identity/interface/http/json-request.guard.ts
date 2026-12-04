import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { DomainError } from "@vetoflux/errors";
import type { FastifyRequest } from "fastify";
import { HttpRefusal } from "../../../../shared/http/http-error.ts";
import { AUTH_HTTP_CONFIG, type AuthHttpConfig } from "./identity-http.tokens.ts";

/** Refuses any body that is not JSON (415). Runs before the body is validated or used. */
export function requireJson(request: FastifyRequest): void {
  // A form or text/plain POST can be sent by any web page without a CORS preflight. Requiring
  // JSON forces the browser to ask first, and the CORS policy then says no to other sites.
  const type = request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") {
    throw new HttpRefusal(415, "VF_VALIDATION_FAILED", "The request body must be JSON.");
  }
}

/** For routes that take a JSON body but set no cookie (verify email). */
@Injectable()
export class JsonBodyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    requireJson(context.switchToHttp().getRequest<FastifyRequest>());
    return true;
  }
}

/**
 * CSRF defence for the routes that read or set the refresh cookie (signup, login, refresh,
 * logout; spec Q8). The browser sends that cookie on its own, so these routes must make sure
 * the request really comes from the dashboard:
 * - `Origin` must be exactly DASHBOARD_ORIGIN. A missing Origin is refused too: browsers always
 *   send it on a cross-site POST, so only a non-browser client would leave it out.
 * - The body must be JSON (see `requireJson`).
 */
@Injectable()
export class DashboardOriginGuard implements CanActivate {
  readonly #config: AuthHttpConfig;

  constructor(@Inject(AUTH_HTTP_CONFIG) config: AuthHttpConfig) {
    this.#config = config;
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (request.headers.origin !== this.#config.dashboardOrigin) {
      throw new DomainError("VF_FORBIDDEN", "This request must come from the dashboard.");
    }
    requireJson(request);
    return true;
  }
}
