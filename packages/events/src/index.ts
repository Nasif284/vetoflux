import { ConfigChanged as ConfigChangedMessage } from "../gen/ts/vetoflux/events/v1/config_changed.ts";
import { EventEnvelope as EventEnvelopeMessage } from "../gen/ts/vetoflux/events/v1/envelope.ts";
import { ToolChanged as ToolChangedMessage } from "../gen/ts/vetoflux/events/v1/tool_changed.ts";

export type { ConfigChanged } from "../gen/ts/vetoflux/events/v1/config_changed.ts";
export type { EventEnvelope } from "../gen/ts/vetoflux/events/v1/envelope.ts";
export type { Finding, ToolChanged } from "../gen/ts/vetoflux/events/v1/tool_changed.ts";
export { ToolChangeDetector, ToolChangeType } from "../gen/ts/vetoflux/events/v1/tool_changed.ts";

export const CONFIG_CHANGES_TOPIC = "vf.config-changes.v1";

export const CONFIG_CHANGED_SCHEMA_VERSION = 1;

export function encodeConfigChanged(message: ConfigChangedMessage): Uint8Array {
  return ConfigChangedMessage.encode(message).finish();
}

export function decodeConfigChanged(bytes: Uint8Array): ConfigChangedMessage {
  return ConfigChangedMessage.decode(bytes);
}

export const TOOL_CHANGES_TOPIC = "vf.tool-changes.v1";

export const TOOL_CHANGED_SCHEMA_VERSION = 1;

export function encodeToolChanged(message: ToolChangedMessage): Uint8Array {
  return ToolChangedMessage.encode(message).finish();
}

export function decodeToolChanged(bytes: Uint8Array): ToolChangedMessage {
  return ToolChangedMessage.decode(bytes);
}

export function encodeEventEnvelope(message: EventEnvelopeMessage): Uint8Array {
  return EventEnvelopeMessage.encode(message).finish();
}

/** Throws on malformed bytes; a payload this version does not know leaves every payload unset. */
export function decodeEventEnvelope(bytes: Uint8Array): EventEnvelopeMessage {
  return EventEnvelopeMessage.decode(bytes);
}
