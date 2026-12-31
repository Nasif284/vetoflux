import type { IAuthorizedAgent } from "./authorize-agent.use-case.port.ts";

export interface IListToolsInput {
  readonly access: IAuthorizedAgent;
  readonly sessionToken: string | null;
  /** One this gateway gave out in the same session. */
  readonly cursor: string | null;
  readonly signal: AbortSignal;
}

export interface IListToolsResult {
  /** Only granted, active and unchanged tools, each with its name and hashed fields. */
  readonly tools: readonly Readonly<Record<string, unknown>>[];
  readonly nextCursor: string | null;
}

export interface IListTools {
  execute(input: IListToolsInput): Promise<IListToolsResult>;
}

export const LIST_TOOLS = Symbol("ListTools");
