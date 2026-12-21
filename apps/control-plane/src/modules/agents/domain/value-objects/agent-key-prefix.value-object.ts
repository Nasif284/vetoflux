import { AgentKeyModes, type AgentKeyMode } from "../enums/agent-key-mode.enum.ts";
import { AgentsErrors } from "../errors/agents.errors.ts";

const PREFIX_LENGTH = 12;
const LIVE_START = "vf_live_";
const TEST_START = "vf_test_";

/** The first 12 characters of a key, shown in lists: 24 random bits, never enough to use it. */
export class AgentKeyPrefix {
  readonly value: string;
  readonly mode: AgentKeyMode;

  private constructor(value: string, mode: AgentKeyMode) {
    this.value = value;
    this.mode = mode;
  }

  static create(raw: string): AgentKeyPrefix {
    if (raw.length !== PREFIX_LENGTH) {
      throw AgentsErrors.keyMaterialInvalid();
    }
    if (raw.startsWith(LIVE_START)) {
      return new AgentKeyPrefix(raw, AgentKeyModes.LIVE);
    }
    if (raw.startsWith(TEST_START)) {
      return new AgentKeyPrefix(raw, AgentKeyModes.TEST);
    }
    throw AgentsErrors.keyMaterialInvalid();
  }
}
