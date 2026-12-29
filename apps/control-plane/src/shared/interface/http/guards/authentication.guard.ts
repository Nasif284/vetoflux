import { Inject, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { DomainError, ErrorCodes, isDomainError } from "@vetoflux/errors";
import { IS_PUBLIC_KEY } from "../decorators/public.decorator.ts";
import { SharedErrors } from "../../../domain/errors/shared.errors.ts";

export interface IPrincipal {
  userId: string;
}

export interface IRequestAuthenticator {
  authenticate(token: string): Promise<IPrincipal>;
}

export const REQUEST_AUTHENTICATOR = Symbol("RequestAuthenticator");

interface IAuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  principal?: IPrincipal;
}

const BEARER_HEADER = /^Bearer ([A-Za-z0-9\-._~+/]+=*)$/i;

const PASS_THROUGH_CODES: ReadonlySet<string> = new Set([
  ErrorCodes.UNAUTHENTICATED,
  ErrorCodes.TOKEN_EXPIRED,
]);

export class AuthenticationGuard implements CanActivate {
  readonly #reflector: Reflector;
  readonly #authenticator: IRequestAuthenticator;

  constructor(
    @Inject(Reflector) reflector: Reflector,
    @Inject(REQUEST_AUTHENTICATOR) authenticator: IRequestAuthenticator,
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

    const request = context.switchToHttp().getRequest<IAuthenticatedRequest>();
    const token = readBearerToken(request.headers["authorization"]);
    if (token === undefined) {
      throw unauthenticated();
    }

    request.principal = await this.#authenticate(token);
    return true;
  }

  async #authenticate(token: string): Promise<IPrincipal> {
    let principal: unknown;
    try {
      principal = await this.#authenticator.authenticate(token);
    } catch (error) {
      if (isDomainError(error) && PASS_THROUGH_CODES.has(error.code)) {
        throw error;
      }
      throw unauthenticated(error);
    }
    if (!hasUserId(principal)) {
      throw unauthenticated();
    }
    return { userId: principal.userId };
  }
}

function readBearerToken(header: string | string[] | undefined): string | undefined {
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
  return SharedErrors.authenticationRequired({ cause });
}
