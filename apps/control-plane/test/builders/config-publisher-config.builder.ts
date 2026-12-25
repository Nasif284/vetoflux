import type { Env } from "@vetoflux/config";
import {
  loadConfigPublisherConfig,
  type ConfigPublisherConfig,
} from "../../src/shared/infrastructure/config/config-publisher-config.ts";

type EnvOverrides = Partial<Record<string, string>>;

const VALID_ENV: Readonly<Record<string, string>> = {
  CONFIG_PUBLISHER_DATABASE_URL: "postgresql://s4_publisher:placeholder@127.0.0.1:5432/vf_control",
  REDIS_URL: "redis://127.0.0.1:6379",
  REDIS_USERNAME: "s4_control",
  REDIS_PASSWORD: "placeholder",
  LOCAL_KMS_KEY: Buffer.alloc(32, 0x44).toString("base64"),
  LOCAL_KMS_KEY_ID: "local-dev-1",
  GATEWAY_LOCAL_KMS_KEY: Buffer.alloc(32, 0x55).toString("base64"),
  GATEWAY_LOCAL_KMS_KEY_ID: "local-gateway-1",
  CONFIG_PUBLISH_POLL_INTERVAL_MS: "100",
};

export class ConfigPublisherConfigBuilder {
  readonly #overrides: EnvOverrides;

  constructor(overrides: EnvOverrides = {}) {
    this.#overrides = overrides;
  }

  with(overrides: EnvOverrides): ConfigPublisherConfigBuilder {
    return new ConfigPublisherConfigBuilder({ ...this.#overrides, ...overrides });
  }

  env(): Env {
    return { ...VALID_ENV, ...this.#overrides };
  }

  build(): ConfigPublisherConfig {
    return loadConfigPublisherConfig(this.env());
  }
}

export function aConfigPublisherConfig(): ConfigPublisherConfigBuilder {
  return new ConfigPublisherConfigBuilder();
}
