import type { IPageInfo } from "../../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ToolListFilter } from "../../../../domain/enums/tool-list-filter.enum.ts";
import type { IToolSummary } from "./get-tool.use-case.port.ts";

export interface IListToolsInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  upstreamId?: string;
  status?: ToolListFilter;
  page?: number;
  limit?: number;
}

export interface IListToolsResult extends IPageInfo {
  items: IToolSummary[];
}

export interface IListTools {
  execute(input: IListToolsInput): Promise<IListToolsResult>;
}

export const LIST_TOOLS = Symbol("ListTools");
