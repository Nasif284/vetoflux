import { Inject, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { DomainError, ErrorCodes, isDomainError } from "@vetoflux/errors";
import { WORKSPACE_ACTION_KEY } from "../decorators/require-workspace-action.decorator.ts";
import type { IPrincipal } from "./authentication.guard.ts";
import { parseWorkspaceId } from "./workspace-id.ts";
import { SharedErrors } from "../../../domain/errors/shared.errors.ts";

export interface IWorkspaceAccessRequest {
  userId: string;
  workspaceId: string;
  action: string;
}

export interface IWorkspaceAuthorizer {
  authorize(request: IWorkspaceAccessRequest): Promise<boolean>;
  knownActions(): readonly string[];
}

export const WORKSPACE_AUTHORIZER = Symbol("WorkspaceAuthorizer");

interface IWorkspaceRequest {
  params?: Record<string, string | undefined>;
  principal?: IPrincipal;
  workspaceId?: string;
}

export class WorkspaceAccessGuard implements CanActivate {
  readonly #reflector: Reflector;
  readonly #authorizer: IWorkspaceAuthorizer;

  constructor(
    @Inject(Reflector) reflector: Reflector,
    @Inject(WORKSPACE_AUTHORIZER) authorizer: IWorkspaceAuthorizer,
  ) {
    this.#reflector = reflector;
    this.#authorizer = authorizer;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<IWorkspaceRequest>();
    const rawWorkspaceId = request.params?.["ws"];
    if (rawWorkspaceId === undefined) {
      return true;
    }

    const action = this.#reflector.getAllAndOverride<string | undefined>(WORKSPACE_ACTION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (action === undefined) {
      throw forbidden();
    }
    const workspaceId = parseWorkspaceId(rawWorkspaceId);
    if (workspaceId === undefined) {
      throw SharedErrors.notFound();
    }
    if (request.principal === undefined) {
      throw SharedErrors.authenticationRequired();
    }

    const allowed = await this.#authorize({
      userId: request.principal.userId,
      workspaceId,
      action,
    });
    if (allowed !== true) {
      throw forbidden();
    }
    request.workspaceId = workspaceId;
    return true;
  }

  async #authorize(accessRequest: IWorkspaceAccessRequest): Promise<unknown> {
    try {
      return await this.#authorizer.authorize(accessRequest);
    } catch (error) {
      if (isDomainError(error) && error.code === ErrorCodes.FORBIDDEN) {
        throw error;
      }
      throw forbidden(error);
    }
  }
}

function forbidden(cause?: unknown): DomainError {
  return SharedErrors.notAllowedInWorkspace({ cause });
}
