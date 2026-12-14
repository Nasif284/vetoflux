export interface AuthorizeWorkspaceActionInput {
  userId: string;
  /** The database UUID, without the `ws_` prefix. */
  workspaceId: string;
  action: string;
}

export interface AuthorizeWorkspaceAction {
  execute(input: AuthorizeWorkspaceActionInput): Promise<void>;
  /** Every action a route may declare with @RequireWorkspaceAction. */
  knownActions(): readonly string[];
}

export const AUTHORIZE_WORKSPACE_ACTION = Symbol("AuthorizeWorkspaceAction");
