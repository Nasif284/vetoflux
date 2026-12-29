import type { IGetCurrentUserResult } from "../../../application/ports/use-cases/workspaces/get-current-user.use-case.port.ts";
import type { IMeResponse } from "../schemas/me.response.ts";
import { toPublicUserId } from "./member.presenter.ts";
import { toPublicWorkspaceId } from "./workspace.presenter.ts";

export function toMeResponse(result: IGetCurrentUserResult): IMeResponse {
  return {
    user: {
      id: toPublicUserId(result.user.userId.value),
      email: result.user.email.value,
      displayName: result.user.displayName,
      version: result.user.version,
    },
    workspaces: result.workspaces.map(({ workspace, role }) => ({
      id: toPublicWorkspaceId(workspace.id.value),
      slug: workspace.slug.value,
      name: workspace.name.value,
      role: role.value,
    })),
  };
}
