import type { AgentKey } from "../../../domain/value-objects/agent-key.value-object.ts";

export interface IAgentKeyHasher {
  /** The same HMAC-SHA-256 as the control plane stores for the key. */
  hash(key: AgentKey): Uint8Array;
}
