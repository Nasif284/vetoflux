export interface IAuthorizeWorkspaceActionInput {
  userId: string;
  workspaceId: string;
  action: string;
}

export interface IAuthorizeWorkspaceAction {
  execute(input: IAuthorizeWorkspaceActionInput): Promise<void>;
  knownActions(): readonly string[];
}

export const AUTHORIZE_WORKSPACE_ACTION = Symbol("AuthorizeWorkspaceAction");
