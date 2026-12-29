import type { components } from "../../../shared/api-client/schema.gen.ts";

export type AgentResponse = components["schemas"]["AgentResponse"];
export type AgentDetailResponse = components["schemas"]["AgentDetailResponse"];
export type AgentResponsePage = components["schemas"]["AgentResponsePage"];
export type CreateAgentRequest = components["schemas"]["CreateAgentRequest"];
export type UpdateAgentRequest = components["schemas"]["UpdateAgentRequest"];
export type AgentKeyResponse = components["schemas"]["AgentKeyResponse"];
export type AgentKeyResponsePage = components["schemas"]["AgentKeyResponsePage"];
export type CreateAgentKeyRequest = components["schemas"]["CreateAgentKeyRequest"];
export type CreatedAgentKeyResponse = components["schemas"]["CreatedAgentKeyResponse"];
export type RevokeAgentKeyRequest = components["schemas"]["RevokeAgentKeyRequest"];
export type GrantResponse = components["schemas"]["GrantResponse"];
export type SetAgentGrantRequest = components["schemas"]["SetAgentGrantRequest"];
export type PageMeta = components["schemas"]["PageMeta"];

export type AgentEnvironment = AgentResponse["environment"];
export type AgentStatus = AgentResponse["status"];
export type AgentKeyMode = AgentKeyResponse["mode"];
export type AgentKeyState = AgentKeyResponse["state"];
export type GrantToolScope = GrantResponse["toolScope"];
export type RevokeReason = RevokeAgentKeyRequest["reason"];

/** Budgets are in micros (1 dollar = 1,000,000); null means no cap. */
export interface AgentLimits {
  readonly dailyBudgetMicros: number | null;
  readonly sessionBudgetMicros: number | null;
  readonly maxCallsPerDay: number | null;
  readonly maxCallsPerMinute: number;
  readonly maxIdenticalCalls: number;
  readonly loopWindowSeconds: number;
}

export interface AgentSummary extends AgentLimits {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly environment: AgentEnvironment;
  readonly status: AgentStatus;
  readonly createdAt: string;
  readonly archivedAt: string | null;
  readonly version: number;
}

/** What the agent may reach on one upstream. */
export interface AgentGrant {
  readonly upstreamId: string;
  readonly upstreamName: string;
  readonly toolScope: GrantToolScope;
  /** Empty when the scope is all. */
  readonly allowedToolNames: readonly string[];
  /** Only for model providers; null means no cap. */
  readonly maxOutputTokens: number | null;
  readonly updatedAt: string;
}

export interface AgentDetail extends AgentSummary {
  readonly grants: readonly AgentGrant[];
}

/** Replaces the whole grant. */
export interface SetAgentGrantInput {
  readonly toolScope: GrantToolScope;
  readonly allowedToolNames?: string[];
  readonly maxOutputTokens?: number | null;
}

export interface AgentsPageData {
  readonly items: readonly AgentSummary[];
  readonly meta: PageMeta;
}

export interface CreateAgentInput {
  readonly name: string;
  readonly description: string;
  readonly environment: AgentEnvironment;
  readonly dailyBudgetMicros: number | null;
  readonly maxCallsPerDay: number | null;
}

/** Only the fields to change; `version` is the agent's version as last read. */
export interface UpdateAgentInput extends Partial<AgentLimits> {
  readonly version: number;
  readonly description?: string;
  readonly environment?: AgentEnvironment;
  readonly status?: AgentStatus;
}

export interface AgentKeySummary {
  readonly id: string;
  readonly keyPrefix: string;
  readonly mode: AgentKeyMode;
  readonly state: AgentKeyState;
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
  readonly expiresAt: string | null;
  readonly revokedAt: string | null;
  readonly revokeReason: RevokeReason | null;
}

export interface AgentKeysPageData {
  readonly items: readonly AgentKeySummary[];
  readonly meta: PageMeta;
}

export interface CreateAgentKeyInput {
  readonly mode: AgentKeyMode;
  /** ISO date and time; null means the key never expires. */
  readonly expiresAt: string | null;
}

/** Holds the full key: keep it in component state only, never in a cache. */
export interface CreatedAgentKey {
  readonly secret: string;
  readonly mode: AgentKeyMode;
  readonly expiresAt: string | null;
}

export interface RevokeAgentKeyInput {
  readonly keyId: string;
  readonly reason: RevokeReason;
}
