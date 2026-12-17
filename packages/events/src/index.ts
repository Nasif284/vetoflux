import { ConfigChanged as ConfigChangedMessage } from "../gen/ts/vetoflux/events/v1/config_changed.ts";

export type { ConfigChanged } from "../gen/ts/vetoflux/events/v1/config_changed.ts";

export const CONFIG_CHANGES_TOPIC = "vf.config-changes.v1";

export const CONFIG_CHANGED_SCHEMA_VERSION = 1;

export function encodeConfigChanged(message: ConfigChangedMessage): Uint8Array {
  return ConfigChangedMessage.encode(message).finish();
}

export function decodeConfigChanged(bytes: Uint8Array): ConfigChangedMessage {
  return ConfigChangedMessage.decode(bytes);
}
