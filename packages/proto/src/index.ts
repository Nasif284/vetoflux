import { WorkspaceConfig as WorkspaceConfigMessage } from "../gen/ts/vetoflux/config/v1/workspace_config.ts";

export type {
  ActiveKey,
  Agent,
  Grant,
  Header,
  SealedCredential,
  Tool,
  Upstream,
  WorkspaceConfig,
} from "../gen/ts/vetoflux/config/v1/workspace_config.ts";
export {
  AgentStatus,
  AuthType,
  CredentialState,
  Environment,
  FailMode,
  KeyMode,
  LlmProvider,
  ToolScope,
  ToolStatus,
  Transport,
  UpstreamKind,
  UpstreamStatus,
  WorkspaceStatus,
} from "../gen/ts/vetoflux/config/v1/workspace_config.ts";

export function encodeWorkspaceConfig(message: WorkspaceConfigMessage): Uint8Array {
  return WorkspaceConfigMessage.encode(message).finish();
}

/** Throws on malformed bytes; enum numbers this version does not know pass through unchanged. */
export function decodeWorkspaceConfig(bytes: Uint8Array): WorkspaceConfigMessage {
  return WorkspaceConfigMessage.decode(bytes);
}
