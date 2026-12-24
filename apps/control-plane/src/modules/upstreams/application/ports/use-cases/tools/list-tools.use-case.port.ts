import type { PageInfo } from "../../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ToolListFilter } from "../../../../domain/enums/tool-list-filter.enum.ts";
import type { ToolSummary } from "./get-tool.use-case.port.ts";

export interface ListToolsInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  upstreamId?: string;
  status?: ToolListFilter;
  page?: number;
  limit?: number;
}

export interface ListToolsResult extends PageInfo {
  items: ToolSummary[];
}

export interface ListTools {
  execute(input: ListToolsInput): Promise<ListToolsResult>;
}

export const LIST_TOOLS = Symbol("ListTools");
