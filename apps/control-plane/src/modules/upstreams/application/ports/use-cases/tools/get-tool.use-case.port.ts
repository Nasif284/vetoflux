import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { LabelSource } from "../../../../domain/enums/label-source.enum.ts";
import type { ToolHeldReason } from "../../../../domain/enums/tool-held-reason.enum.ts";
import type { ToolStatus } from "../../../../domain/enums/tool-status.enum.ts";
import type { ToolLabelsInput } from "../../../../domain/value-objects/tool-labels.value-object.ts";

export interface GetToolInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  toolId: string;
}

export interface ToolSummary {
  id: string;
  upstreamId: string;
  name: string;
  /** Untrusted text from the upstream. */
  title: string | null;
  status: ToolStatus;
  heldReason: ToolHeldReason | null;
  labels: ToolLabelsInput;
  labelSource: LabelSource;
  currentFingerprintId: string;
  approvedFingerprintId: string | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export interface GetToolResult extends ToolSummary {
  /** Untrusted JSON from the upstream. */
  currentDefinition: Record<string, unknown>;
}

export interface GetTool {
  execute(input: GetToolInput): Promise<GetToolResult>;
}

export const GET_TOOL = Symbol("GetTool");
