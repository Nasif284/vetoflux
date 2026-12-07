import { Inject, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { DomainError, isDomainError } from "@vetoflux/errors";
import { WORKSPACE_ACTION_KEY } from "../decorators/require-workspace-action.decorator.ts";
import type { Principal } from "./authentication.guard.ts";
import { parseWorkspaceId } from "./workspace-id.ts";

export interface WorkspaceAccessRequest {
  userId: string;
  /** The database UUID, without the `ws_` prefix. */
  workspaceId: string;
  action: string;
}

/** Decides whether a user may perform an action in a workspace. */
export interface WorkspaceAuthorizer {
  /** Resolves true only when the action is allowed. Anything else, or a rejection, denies. */
  authorize(request: WorkspaceAccessRequest): Promise<boolean>;
  /** Every action name a route may declare; checked at startup by checkRoutePolicy. */
  knownActions(): readonly string[];
}

export const WORKSPACE_AUTHORIZER = Symbol("WorkspaceAuthorizer");

interface WorkspaceRequest {
  params?: Record<string, string | undefined>;
  principal?: Principal;
  workspaceId?: string;
}

/**
 * Global guard, after AuthenticationGuard: a route with a `{ws}` parameter must declare an
 * action and pass the WorkspaceAuthorizer. See docs/specs/s4-foundation.md §4.8.
 */
export class WorkspaceAccessGuard implements CanActivate {
  readonly #reflector: Reflector;
  readonly #authorizer: WorkspaceAuthorizer;

  constructor(
    @Inject(Reflector) reflector: Reflector,
    @Inject(WORKSPACE_AUTHORIZER) authorizer: WorkspaceAuthorizer,
  ) {
    this.#reflector = reflector;
    this.#authorizer = authorizer;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<WorkspaceRequest>();
    const rawWorkspaceId = request.params?.["ws"];
    if (rawWorkspaceId === undefined) {
      return true;
    }

    const action = this.#reflector.getAllAndOverride<string | undefined>(WORKSPACE_ACTION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    // Security: checkRoutePolicy refuses to start in this case; denying here is the backstop.
    if (action === undefined) {
      throw forbidden();
    }
    const workspaceId = parseWorkspaceId(rawWorkspaceId);
    // Security: 404, not 400, so a malformed ID looks the same as another tenant's (api.md).
    if (workspaceId === undefined) {
      throw new DomainError("VF_NOT_FOUND", "Not found");
    }
    if (request.principal === undefined) {
      throw new DomainError("VF_UNAUTHENTICATED", "Authentication required");
    }

    const allowed = await this.#authorize({
      userId: request.principal.userId,
      workspaceId,
      action,
    });
    // Security: only an explicit `true` allows; false, undefined or a truthy non-boolean denies.
    if (allowed !== true) {
      throw forbidden();
    }
    request.workspaceId = workspaceId;
    return true;
  }

  async #authorize(accessRequest: WorkspaceAccessRequest): Promise<unknown> {
    try {
      return await this.#authorizer.authorize(accessRequest);
    } catch (error) {
      if (isDomainError(error) && error.code === "VF_FORBIDDEN") {
        throw error;
      }
      // Security: any other failure denies, and its message never reaches the client.
      throw forbidden(error);
    }
  }
}

function forbidden(cause?: unknown): DomainError {
  return new DomainError("VF_FORBIDDEN", "Not allowed in this workspace", { cause });
}
