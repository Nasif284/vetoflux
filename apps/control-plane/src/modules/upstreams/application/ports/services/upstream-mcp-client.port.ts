import type { UpstreamSyncFailure } from "../../../domain/enums/upstream-sync-failure.enum.ts";
import type { UpstreamTransport } from "../../../domain/enums/upstream-transport.enum.ts";
import type { AuthHeaderName } from "../../../domain/value-objects/auth-header-name.value-object.ts";
import type { UpstreamBaseUrl } from "../../../domain/value-objects/upstream-base-url.value-object.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";

export interface IMcpTarget {
  baseUrl: UpstreamBaseUrl;
  transport: UpstreamTransport;
  authHeaderName: AuthHeaderName | null;
}

export type ListToolsResult =
  | { outcome: "listed"; tools: readonly unknown[]; durationMs: number }
  | { outcome: "failed"; failure: UpstreamSyncFailure };

export interface IUpstreamMcpClient {
  /** `tools` is unchecked upstream data. A failed call is a result, so its category is not lost. */
  listTools(target: IMcpTarget, credential: UpstreamCredential | null): Promise<ListToolsResult>;
}
