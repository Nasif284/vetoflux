import {
  CONFIG_CHANGES_TOPIC,
  decodeConfigChanged,
  decodeToolChanged,
  encodeConfigChanged,
  encodeEventEnvelope,
  encodeToolChanged,
  TOOL_CHANGES_TOPIC,
  ToolChangeType,
  type EventEnvelope,
} from "@vetoflux/events";
import type {
  EncodeEnvelopeResult,
  IEnvelopeEncoder,
} from "../../../application/ports/services/envelope-encoder.port.ts";
import type { OutboxEvent } from "../../../domain/entities/outbox-event.entity.ts";
import {
  RelayFailureReasons,
  type RelayFailureReason,
} from "../../../domain/enums/relay-failure-reason.enum.ts";

type EnvelopePayload = Pick<EventEnvelope, "configChanged" | "toolChanged">;

/** Returns null when the payload cannot be sent without losing or misreading something. */
type PayloadReader = (event: OutboxEvent) => EnvelopePayload | null;

const PRODUCER_SERVICE = "control-plane";

// The topic limit is 1 MiB, and Kafka adds the key, the headers and its own record fields.
const MAX_ENVELOPE_BYTES = 1_000_000;

// Security: the allowlist; an event for any other topic is never sent.
const PAYLOAD_READERS: ReadonlyMap<string, PayloadReader> = new Map([
  [CONFIG_CHANGES_TOPIC, readConfigChanged],
  [TOOL_CHANGES_TOPIC, readToolChanged],
]);

export class ProtobufEnvelopeEncoder implements IEnvelopeEncoder {
  readonly #producer: NonNullable<EventEnvelope["producer"]>;

  constructor(options: { instanceId: string; buildVersion: string }) {
    this.#producer = {
      service: PRODUCER_SERVICE,
      instanceId: options.instanceId,
      buildVersion: options.buildVersion,
    };
  }

  encode(event: OutboxEvent, producedAt: Date): EncodeEnvelopeResult {
    const readPayload = PAYLOAD_READERS.get(event.stream.topic);
    if (readPayload === undefined) {
      return failed(RelayFailureReasons.UNKNOWN_TOPIC);
    }
    const payload = readPayload(event);
    if (payload === null) {
      return failed(RelayFailureReasons.PAYLOAD_UNREADABLE);
    }
    const value = encodeEventEnvelope({
      eventId: event.id,
      eventType: event.eventType,
      schemaVersion: event.schemaVersion,
      workspaceId: event.stream.workspaceId.value,
      occurredAt: toTimestamp(event.createdAt),
      producedAt: toTimestamp(producedAt),
      producer: this.#producer,
      traceId: "",
      spanId: "",
      correlationId: "",
      causationId: "",
      ...payload,
    });
    return value.length > MAX_ENVELOPE_BYTES
      ? failed(RelayFailureReasons.MESSAGE_TOO_LARGE)
      : { outcome: "encoded", value };
  }
}

function failed(reason: RelayFailureReason): EncodeEnvelopeResult {
  return { outcome: "failed", reason };
}

function readConfigChanged({ payload, eventType }: OutboxEvent): EnvelopePayload | null {
  const configChanged = decodeExactly(payload, decodeConfigChanged, encodeConfigChanged);
  return configChanged?.changeType === eventType ? { configChanged } : null;
}

function readToolChanged({ payload }: OutboxEvent): EnvelopePayload | null {
  const toolChanged = decodeExactly(payload, decodeToolChanged, encodeToolChanged);
  return toolChanged === null ||
    toolChanged.changeType === ToolChangeType.TOOL_CHANGE_TYPE_UNSPECIFIED
    ? null
    : { toolChanged };
}

function decodeExactly<T>(
  bytes: Uint8Array,
  decode: (bytes: Uint8Array) => T,
  encode: (message: T) => Uint8Array,
): T | null {
  try {
    const message = decode(bytes);
    // Security: decoding drops fields this build does not know; an audit event must keep them all.
    return Buffer.from(encode(message)).equals(bytes) ? message : null;
  } catch {
    return null;
  }
}

function toTimestamp(time: Date): { seconds: bigint; nanos: number } {
  const ms = time.getTime();
  const seconds = Math.floor(ms / 1000);
  return { seconds: BigInt(seconds), nanos: (ms - seconds * 1000) * 1_000_000 };
}
