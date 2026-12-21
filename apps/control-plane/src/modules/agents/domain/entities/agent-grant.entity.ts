import { ErrorRules } from "@vetoflux/errors";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import {
  GrantableUpstreamKinds,
  type GrantableUpstreamKind,
} from "../enums/grantable-upstream-kind.enum.ts";
import { ToolScopes, type ToolScope } from "../enums/tool-scope.enum.ts";
import { AgentsErrors } from "../errors/agents.errors.ts";
import type { AgentId } from "../value-objects/agent-id.value-object.ts";
import { ToolNames } from "../value-objects/tool-name.value-object.ts";
import type { UpstreamId } from "../value-objects/upstream-id.value-object.ts";

const MAX_OUTPUT_TOKENS = 200_000;

interface AgentGrantState {
  id: string;
  workspaceId: WorkspaceId;
  agentId: AgentId;
  upstreamId: UpstreamId;
  toolScope: ToolScope;
  allowedToolNames: ToolNames;
  allowedModels: readonly string[];
  maxOutputTokens: number | null;
  // Null once that user's row is deleted (ON DELETE SET NULL); the row must stay usable.
  createdBy: UserId | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SetAgentGrantInput {
  id: string;
  workspaceId: WorkspaceId;
  agentId: AgentId;
  upstreamId: UpstreamId;
  upstreamKind: GrantableUpstreamKind;
  toolScope: ToolScope;
  allowedToolNames: readonly string[];
  allowedModels: readonly string[];
  maxOutputTokens: number | null;
  actor: UserId;
  now: Date;
}

export type RestoreAgentGrantInput = AgentGrantState;

function checkToolScope(input: SetAgentGrantInput): ToolNames {
  // An LLM provider has no tools: its grant always covers the whole provider.
  if (
    input.upstreamKind === GrantableUpstreamKinds.LLM_PROVIDER &&
    input.toolScope === ToolScopes.LISTED
  ) {
    throw AgentsErrors.grantInvalid("toolScope", ErrorRules.ONE_OF);
  }
  const hasNames = input.allowedToolNames.length > 0;
  if (input.toolScope === ToolScopes.LISTED && !hasNames) {
    throw AgentsErrors.grantInvalid("allowedToolNames", ErrorRules.REQUIRED);
  }
  if (input.toolScope === ToolScopes.ALL && hasNames) {
    throw AgentsErrors.grantInvalid("allowedToolNames", ErrorRules.NOT_ALLOWED);
  }
  return ToolNames.create(input.allowedToolNames);
}

function checkModelLimits(input: SetAgentGrantInput): void {
  // Model lists need the provider's model catalogue, which arrives after Day 4 (spec Q11).
  if (input.allowedModels.length > 0) {
    throw AgentsErrors.grantInvalid("allowedModels", ErrorRules.NOT_ALLOWED);
  }
  const tokens = input.maxOutputTokens;
  if (tokens === null) {
    return;
  }
  if (input.upstreamKind !== GrantableUpstreamKinds.LLM_PROVIDER) {
    throw AgentsErrors.grantInvalid("maxOutputTokens", ErrorRules.NOT_ALLOWED);
  }
  if (!Number.isInteger(tokens) || tokens < 1 || tokens > MAX_OUTPUT_TOKENS) {
    throw AgentsErrors.grantInvalid("maxOutputTokens", ErrorRules.RANGE);
  }
}

/** What one agent may use on one upstream. */
export class AgentGrant {
  readonly #state: AgentGrantState;

  private constructor(state: AgentGrantState) {
    this.#state = state;
  }

  static set(input: SetAgentGrantInput): AgentGrant {
    const allowedToolNames = checkToolScope(input);
    checkModelLimits(input);
    return new AgentGrant({
      id: input.id,
      workspaceId: input.workspaceId,
      agentId: input.agentId,
      upstreamId: input.upstreamId,
      toolScope: input.toolScope,
      allowedToolNames,
      allowedModels: Object.freeze([...input.allowedModels]),
      maxOutputTokens: input.maxOutputTokens,
      createdBy: input.actor,
      createdAt: new Date(input.now.getTime()),
      updatedAt: new Date(input.now.getTime()),
    });
  }

  static restore(input: RestoreAgentGrantInput): AgentGrant {
    return new AgentGrant({
      ...input,
      allowedModels: Object.freeze([...input.allowedModels]),
      createdAt: new Date(input.createdAt.getTime()),
      updatedAt: new Date(input.updatedAt.getTime()),
    });
  }

  get id(): string {
    return this.#state.id;
  }

  get workspaceId(): WorkspaceId {
    return this.#state.workspaceId;
  }

  get agentId(): AgentId {
    return this.#state.agentId;
  }

  get upstreamId(): UpstreamId {
    return this.#state.upstreamId;
  }

  get toolScope(): ToolScope {
    return this.#state.toolScope;
  }

  get allowedToolNames(): ToolNames {
    return this.#state.allowedToolNames;
  }

  get allowedModels(): readonly string[] {
    return this.#state.allowedModels;
  }

  get maxOutputTokens(): number | null {
    return this.#state.maxOutputTokens;
  }

  get createdBy(): UserId | null {
    return this.#state.createdBy;
  }

  get createdAt(): Date {
    return new Date(this.#state.createdAt.getTime());
  }

  get updatedAt(): Date {
    return new Date(this.#state.updatedAt.getTime());
  }
}
