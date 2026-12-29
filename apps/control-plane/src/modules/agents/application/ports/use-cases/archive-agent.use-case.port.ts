import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IAgentSummary } from "./create-agent.use-case.port.ts";

export interface IArchiveAgentInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  agentId: string;
}

export type ArchiveAgentResult = IAgentSummary;

export interface IArchiveAgent {
  execute(input: IArchiveAgentInput): Promise<ArchiveAgentResult>;
}

export const ARCHIVE_AGENT = Symbol("ArchiveAgent");
