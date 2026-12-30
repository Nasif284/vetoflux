import { createHash } from "node:crypto";
import type { IAgentKeyHasher } from "../../../src/application/ports/services/agent-key-hasher.port.ts";
import type { AgentKey } from "../../../src/domain/value-objects/agent-key.value-object.ts";

/** What the fake hasher answers for a key, so a test can publish it without counting a call. */
export function fakeKeyHash(rawKey: string): Uint8Array {
  return Uint8Array.from(createHash("sha256").update(rawKey).digest());
}

export class FakeAgentKeyHasher implements IAgentKeyHasher {
  calls = 0;

  hash(key: AgentKey): Uint8Array {
    this.calls += 1;
    return fakeKeyHash(key.reveal());
  }
}
