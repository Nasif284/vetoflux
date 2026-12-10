import { ConfigChanged as ConfigChangedMessage } from "../gen/ts/vetoflux/events/v1/config_changed.ts";

export type { ConfigChanged } from "../gen/ts/vetoflux/events/v1/config_changed.ts";

/** Kafka topic of `ConfigChanged` events (docs/plan/db/events.txt). */
export const CONFIG_CHANGES_TOPIC = "vf.config-changes.v1";

/** Version of the `ConfigChanged` message written with each outbox row. */
export const CONFIG_CHANGED_SCHEMA_VERSION = 1;

/** Protobuf bytes of the message; every field must be given, so none is left out by mistake. */
export function encodeConfigChanged(message: ConfigChangedMessage): Uint8Array {
  return ConfigChangedMessage.encode(message).finish();
}

/** Reads protobuf bytes back into a message. Throws on bytes that are not valid protobuf. */
export function decodeConfigChanged(bytes: Uint8Array): ConfigChangedMessage {
  return ConfigChangedMessage.decode(bytes);
}
