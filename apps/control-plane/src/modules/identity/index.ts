// The identity module's public surface. Code outside the module (src/auth, other modules)
// imports only from here, never from the module's layers (spec §4.1).

export { AuthenticateAccessToken } from "./application/use-cases/authenticate-access-token.ts";
export { AuthorizeWorkspaceAction } from "./application/use-cases/authorize-workspace-action.ts";
export type { Role, WorkspaceAction } from "./domain/role.ts";
