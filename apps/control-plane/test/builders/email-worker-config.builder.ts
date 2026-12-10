import type { Env } from "@vetoflux/config";
import {
  loadEmailWorkerConfig,
  type EmailWorkerConfig,
} from "../../src/shared/infrastructure/config/email-worker-config.ts";

type EnvOverrides = Partial<Record<string, string>>;

// The same payload key and dashboard origin as test/builders/config.builder.ts, so the worker
// can open what the API sealed.
const VALID_ENV: Readonly<Record<string, string>> = {
  EMAIL_WORKER_DATABASE_URL: "postgresql://s4_system:placeholder@127.0.0.1:5432/vf_control",
  EMAIL_PAYLOAD_KEY: "MzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzM=",
  DASHBOARD_ORIGIN: "http://localhost:5173",
  EMAIL_FROM: "no-reply@vetoflux.example",
  SMTP_HOST: "localhost",
  SMTP_PORT: "1025",
  SMTP_REQUIRE_TLS: "false",
  EMAIL_POLL_INTERVAL_MS: "100",
};

/** Builds a valid EmailWorkerConfig; each test overrides only what it cares about. */
export class EmailWorkerConfigBuilder {
  readonly #overrides: EnvOverrides;

  constructor(overrides: EnvOverrides = {}) {
    this.#overrides = overrides;
  }

  /** Returns a new builder with the given environment variables set. */
  with(overrides: EnvOverrides): EmailWorkerConfigBuilder {
    return new EmailWorkerConfigBuilder({ ...this.#overrides, ...overrides });
  }

  /** The environment the config is loaded from. */
  env(): Env {
    return { ...VALID_ENV, ...this.#overrides };
  }

  build(): EmailWorkerConfig {
    return loadEmailWorkerConfig(this.env());
  }
}

export function anEmailWorkerConfig(): EmailWorkerConfigBuilder {
  return new EmailWorkerConfigBuilder();
}
