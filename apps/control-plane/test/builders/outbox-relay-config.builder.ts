import type { Env } from "@vetoflux/config";
import {
  loadOutboxRelayConfig,
  type OutboxRelayConfig,
} from "../../src/shared/infrastructure/config/outbox-relay-config.ts";

type EnvOverrides = Partial<Record<string, string>>;

const VALID_ENV: Readonly<Record<string, string>> = {
  OUTBOX_RELAY_DATABASE_URL: "postgresql://s4_relay:placeholder@127.0.0.1:5432/vf_control",
  KAFKA_BROKERS: "localhost:9092",
  KAFKA_SECURITY: "plaintext",
  OUTBOX_RELAY_POLL_INTERVAL_MS: "100",
};

export class OutboxRelayConfigBuilder {
  readonly #overrides: EnvOverrides;

  constructor(overrides: EnvOverrides = {}) {
    this.#overrides = overrides;
  }

  with(overrides: EnvOverrides): OutboxRelayConfigBuilder {
    return new OutboxRelayConfigBuilder({ ...this.#overrides, ...overrides });
  }

  env(): Env {
    return { ...VALID_ENV, ...this.#overrides };
  }

  build(): OutboxRelayConfig {
    return loadOutboxRelayConfig(this.env());
  }
}

export function anOutboxRelayConfig(): OutboxRelayConfigBuilder {
  return new OutboxRelayConfigBuilder();
}
