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

export interface IUpstreamSummary {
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

export interface IGrantedAgent {
  readonly agentId: string;
  readonly agentName: string;
}

export interface IUpstreamDetail extends IUpstreamSummary {
  readonly grantedAgents: readonly IGrantedAgent[];
}

export interface IUpstreamsPageData {
  readonly items: readonly IUpstreamSummary[];
  readonly meta: PageMeta;
}

/** Holds plain credentials: keep it in the form and the running request only. */
export type CredentialInput =
  { readonly secret: string } | { readonly username: string; readonly password: string };

/** How a credential is sent, with its value; `credential` is left out for no credential. */
export interface IUpstreamAuthInput {
  readonly authType: AuthType;
  readonly authHeaderName?: string;
  readonly credential?: CredentialInput;
}

export interface IAddUpstreamInput extends IUpstreamAuthInput {
  readonly name: string;
  readonly kind: UpstreamKind;
  readonly provider?: Provider;
  readonly baseUrl?: string;
  readonly transport?: Transport;
}

export interface ITestConnectionInput extends IUpstreamAuthInput {
  readonly baseUrl: string;
  readonly transport: RemoteTransport;
}

export interface IConnectionTestResult {
  readonly toolCount: number;
  readonly durationMs: number;
}

/** Only the fields to change. */
export interface IUpstreamChanges {
  readonly baseUrl?: string;
  readonly transport?: RemoteTransport;
  readonly status?: "active" | "disabled";
  readonly credential?: CredentialInput;
}

/** `version` is the upstream's version as last read. */
export interface IUpdateUpstreamInput extends IUpstreamChanges {
  readonly version: number;
}

export interface ISyncResult {
  readonly added: number;
  readonly changed: number;
  readonly removed: number;
  /** Tools that the server had removed before and lists again. */
  readonly restored: number;
  /** Every listed tool that waits for a review, not only those this sync held. */
  readonly held: number;
  readonly toolCount: number;
}
