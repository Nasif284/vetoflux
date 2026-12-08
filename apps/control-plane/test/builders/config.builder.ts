import {
  loadControlPlaneConfig,
  type ControlPlaneConfig,
} from "../../src/shared/infrastructure/config/control-plane-config.ts";

type EnvOverrides = Partial<Record<string, string>>;

const VALID_ENV: Readonly<Record<string, string>> = {
  HOST: "127.0.0.1",
  PORT: "3000",
  DATABASE_URL: "postgresql://s4_app:placeholder@127.0.0.1:5432/vf_control",
  DASHBOARD_ORIGIN: "http://localhost:5173",
  TRUSTED_PROXY_CIDRS: "none",
  READINESS_TIMEOUT_MS: "500",
};

/** Builds a valid ControlPlaneConfig; each test overrides only what it cares about. */
export class ConfigBuilder {
  readonly #overrides: EnvOverrides;

  constructor(overrides: EnvOverrides = {}) {
    this.#overrides = overrides;
  }

  /** Returns a new builder with the given environment variables set. */
  with(overrides: EnvOverrides): ConfigBuilder {
    return new ConfigBuilder({ ...this.#overrides, ...overrides });
  }

  build(): ControlPlaneConfig {
    return loadControlPlaneConfig({ ...VALID_ENV, ...this.#overrides });
  }
}

export function aConfig(): ConfigBuilder {
  return new ConfigBuilder();
}
