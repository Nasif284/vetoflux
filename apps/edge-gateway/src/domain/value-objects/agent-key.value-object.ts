import { KeyModes, type KeyMode } from "../enums/key-mode.enum.ts";
import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";

const LIVE_KEY = /^vf_live_[A-Za-z0-9_-]{43}$/;
const TEST_KEY = /^vf_test_[A-Za-z0-9_-]{43}$/;
const REDACTED = "[redacted]";
const INSPECT_CUSTOM = Symbol.for("nodejs.util.inspect.custom");

/** The full key an agent sent. It prints as [redacted] everywhere; only reveal() returns it. */
export class AgentKey {
  readonly #value: string;
  readonly mode: KeyMode;

  private constructor(value: string, mode: KeyMode) {
    this.#value = value;
    this.mode = mode;
  }

  static parse(raw: string): AgentKey {
    if (LIVE_KEY.test(raw)) {
      return new AgentKey(raw, KeyModes.LIVE);
    }
    if (TEST_KEY.test(raw)) {
      return new AgentKey(raw, KeyModes.TEST);
    }
    throw EdgeGatewayErrors.agentKeyInvalid();
  }

  reveal(): string {
    return this.#value;
  }

  toString(): string {
    return REDACTED;
  }

  toJSON(): string {
    return REDACTED;
  }

  [INSPECT_CUSTOM](): string {
    return REDACTED;
  }
}
