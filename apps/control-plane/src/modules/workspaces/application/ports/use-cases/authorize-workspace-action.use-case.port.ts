export interface AuthorizeWorkspaceActionInput {
  userId: string;
  workspaceId: string;
  action: string;
}

export interface AuthorizeWorkspaceAction {
  execute(input: AuthorizeWorkspaceActionInput): Promise<void>;
  knownActions(): readonly string[];
}

export const AUTHORIZE_WORKSPACE_ACTION = Symbol("AuthorizeWorkspaceAction");
