import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { DomainError } from "@vetoflux/errors";

/**
 * The workspace UUID (without the `ws_` prefix) that WorkspaceAccessGuard set after it allowed
 * the request. Throws VF_INTERNAL (a 500) if there is none: the decorator is on a route without
 * `{ws}`, a bug, and must never reach a handler as undefined or a default.
 */
export const CurrentWorkspace = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<{ workspaceId?: string }>();
    // Security: an empty string counts as absent, so no query ever runs without a workspace.
    if (request.workspaceId === undefined || request.workspaceId === "") {
      throw new DomainError(
        "VF_INTERNAL",
        "@CurrentWorkspace used on a route without an authorized workspace",
      );
    }
    return request.workspaceId;
  },
);
