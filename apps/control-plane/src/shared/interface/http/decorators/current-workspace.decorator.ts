import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { DomainError } from "@vetoflux/errors";

/** The workspace UUID WorkspaceAccessGuard set; throws VF_INTERNAL if none (a route bug). */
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
