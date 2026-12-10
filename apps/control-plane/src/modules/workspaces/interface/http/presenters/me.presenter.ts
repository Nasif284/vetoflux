import type { GetCurrentUserResult } from "../../../application/use-cases/workspaces/get-current-user.use-case.ts";
import type { MeResponse } from "../schemas/me.response.ts";
import { toPublicUserId } from "./member.presenter.ts";
import { toPublicWorkspaceId } from "./workspace.presenter.ts";

// Security: fields are listed one by one at both levels, so nothing else about the user or a
// workspace reaches the response.
export function toMeResponse(result: GetCurrentUserResult): MeResponse {
  return {
    user: {
      id: toPublicUserId(result.user.userId.value),
      email: result.user.email.value,
      display_name: result.user.displayName,
    },
    workspaces: result.workspaces.map(({ workspace, role }) => ({
      id: toPublicWorkspaceId(workspace.id.value),
      slug: workspace.slug.value,
      name: workspace.name.value,
      role: role.value,
    })),
  };
}
