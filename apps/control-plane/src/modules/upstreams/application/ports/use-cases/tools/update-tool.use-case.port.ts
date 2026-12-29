import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ToolStatus } from "../../../../domain/enums/tool-status.enum.ts";
import type { IToolLabelsInput } from "../../../../domain/value-objects/tool-labels.value-object.ts";
import type { IToolSummary } from "./get-tool.use-case.port.ts";

export interface IUpdateToolInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  toolId: string;
  version: number;
  labels?: Partial<IToolLabelsInput>;
  /** `active` means "not disabled": the tool can still come back as held. */
  status?: ToolStatus;
}

export type UpdateToolResult = IToolSummary;

export interface IUpdateTool {
  execute(input: IUpdateToolInput): Promise<UpdateToolResult>;
}

export const UPDATE_TOOL = Symbol("UpdateTool");
