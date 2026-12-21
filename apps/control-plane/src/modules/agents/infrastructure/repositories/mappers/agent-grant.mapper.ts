import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AgentGrant } from "../../../domain/entities/agent-grant.entity.ts";
import { TOOL_SCOPE_VALUES } from "../../../domain/enums/tool-scope.enum.ts";
import { AgentId } from "../../../domain/value-objects/agent-id.value-object.ts";
import { ToolNames } from "../../../domain/value-objects/tool-name.value-object.ts";
import { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import { oneOf } from "./stored-value.ts";

export interface AgentGrantRow {
  id: string;
  workspaceId: string;
  agentId: string;
  upstreamId: string;
  toolScope: string;
  allowedToolNames: string[];
  allowedModels: string[];
  maxOutputTokens: number | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export const AgentGrantMapper = {
  toDomain(row: AgentGrantRow): AgentGrant {
    try {
      if (row.createdBy === null) {
        throw new Error("Agent grant has no creator.");
      }
      return AgentGrant.restore({
        id: row.id,
        workspaceId: WorkspaceId.create(row.workspaceId),
        agentId: AgentId.create(row.agentId),
        upstreamId: UpstreamId.create(row.upstreamId),
        toolScope: oneOf(TOOL_SCOPE_VALUES, row.toolScope, "tool_scope"),
        allowedToolNames: ToolNames.create(row.allowedToolNames),
        allowedModels: [...row.allowedModels],
        maxOutputTokens: row.maxOutputTokens,
        createdBy: UserId.create(row.createdBy),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      });
    } catch (error) {
      throw new Error("A stored agent grant row is not valid.", { cause: error });
    }
  },
};
