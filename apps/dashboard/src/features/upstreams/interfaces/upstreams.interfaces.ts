import type { components } from "../../../shared/api-client/schema.gen.ts";

export type UpstreamResponse = components["schemas"]["UpstreamResponse"];
export type UpstreamDetailResponse = components["schemas"]["UpstreamDetailResponse"];
export type UpstreamResponsePage = components["schemas"]["UpstreamResponsePage"];
export type AddUpstreamRequest = components["schemas"]["AddUpstreamRequest"];
export type UpdateUpstreamRequest = components["schemas"]["UpdateUpstreamRequest"];
export type RotateUpstreamCredentialRequest =
  components["schemas"]["RotateUpstreamCredentialRequest"];
export type TestUpstreamConnectionRequest = components["schemas"]["TestUpstreamConnectionRequest"];
export type ConnectionTestResponse = components["schemas"]["ConnectionTestResponse"];
export type SyncResultResponse = components["schemas"]["SyncResultResponse"];
export type PageMeta = components["schemas"]["PageMeta"];

export type UpstreamKind = UpstreamResponse["kind"];
export type UpstreamStatus = UpstreamResponse["status"];
export type AuthType = UpstreamResponse["authType"];
export type Provider = NonNullable<UpstreamResponse["provider"]>;
export type Transport = NonNullable<UpstreamResponse["transport"]>;
export type RemoteTransport = Exclude<Transport, "stdio">;

export interface UpstreamSummary {
  readonly id: string;
  readonly name: string;
  readonly kind: UpstreamKind;
  readonly provider: Provider | null;
  /** Null for a local MCP server. */
  readonly baseUrl: string | null;
  /** Null for a model provider. */
  readonly transport: Transport | null;
  readonly authType: AuthType;
  readonly authHeaderName: string | null;
  readonly status: UpstreamStatus;
  readonly lastSyncedAt: string | null;
  /** Null when no credential is sent. */
  readonly credentialVersion: number | null;
  /** The last 4 characters; empty when the value is too short to show any. */
  readonly credentialHint: string | null;
  readonly createdAt: string;
  readonly version: number;
}

export interface GrantedAgent {
  readonly agentId: string;
  readonly agentName: string;
}

export interface UpstreamDetail extends UpstreamSummary {
  readonly grantedAgents: readonly GrantedAgent[];
}

export interface UpstreamsPageData {
  readonly items: readonly UpstreamSummary[];
  readonly meta: PageMeta;
}

/** Holds plain credentials: keep it in the form and the running request only. */
export type CredentialInput =
  { readonly secret: string } | { readonly username: string; readonly password: string };

/** How a credential is sent, with its value; `credential` is left out for no credential. */
export interface UpstreamAuthInput {
  readonly authType: AuthType;
  readonly authHeaderName?: string;
  readonly credential?: CredentialInput;
}

export interface AddUpstreamInput extends UpstreamAuthInput {
  readonly name: string;
  readonly kind: UpstreamKind;
  readonly provider?: Provider;
  readonly baseUrl?: string;
  readonly transport?: Transport;
}

export interface TestConnectionInput extends UpstreamAuthInput {
  readonly baseUrl: string;
  readonly transport: RemoteTransport;
}

export interface ConnectionTestResult {
  readonly toolCount: number;
  readonly durationMs: number;
}

/** Only the fields to change. */
export interface UpstreamChanges {
  readonly baseUrl?: string;
  readonly transport?: RemoteTransport;
  readonly status?: "active" | "disabled";
  readonly credential?: CredentialInput;
}

/** `version` is the upstream's version as last read. */
export interface UpdateUpstreamInput extends UpstreamChanges {
  readonly version: number;
}

export interface SyncResult {
  readonly added: number;
  readonly changed: number;
  readonly removed: number;
  /** Tools that the server had removed before and lists again. */
  readonly restored: number;
  /** Every listed tool that waits for a review, not only those this sync held. */
  readonly held: number;
  readonly toolCount: number;
}
