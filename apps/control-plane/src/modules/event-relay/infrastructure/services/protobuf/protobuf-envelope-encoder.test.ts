import {
  CONFIG_CHANGES_TOPIC,
  decodeEventEnvelope,
  encodeConfigChanged,
  encodeToolChanged,
  TOOL_CHANGES_TOPIC,
  ToolChangeDetector,
  ToolChangeType,
  type ConfigChanged,
  type ToolChanged,
} from "@vetoflux/events";
import { describe, expect, it } from "vitest";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { OutboxEvent } from "../../../domain/entities/outbox-event.entity.ts";
import { RelayFailureReasons } from "../../../domain/enums/relay-failure-reason.enum.ts";
import { EventStream } from "../../../domain/value-objects/event-stream.value-object.ts";
import { ProtobufEnvelopeEncoder } from "./protobuf-envelope-encoder.ts";

const MAX_BYTES = 1_000_000;
const EVENT_ID = "0193a5e0-7b1c-7d2e-8f3a-0000000000e1";
const WORKSPACE = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-0000000000aa");
const CREATED_AT = new Date("2026-12-29T10:00:00.250Z");
const PRODUCED_AT = new Date("2026-12-29T10:00:01.500Z");
// Field 99, varint, value 1: valid protobuf that no version of these messages declares.
const UNKNOWN_FIELD = [0x98, 0x06, 0x01];

const encoder = new ProtobufEnvelopeEncoder({ instanceId: "relay-1", buildVersion: "1.2.3" });

function configChanged(overrides: Partial<ConfigChanged> = {}): ConfigChanged {
  return {
    changeType: "key.revoked",
    entityType: "agent_key",
    entityNameAtEvent: "ci key",
    actorUserId: "0193a5e0-7b1c-7d2e-8f3a-0000000000f1",
    actorIp: "192.0.2.10",
    changedFields: ["revoked_at"],
    summary: "Agent key revoked",
    configVersion: 7n,
    policyVersionNo: 0,
    entityId: "0193a5e0-7b1c-7d2e-8f3a-0000000000f2",
    ...overrides,
  };
}

function toolChanged(overrides: Partial<ToolChanged> = {}): ToolChanged {
  return {
    changeType: ToolChangeType.TOOL_CHANGE_TYPE_DISCOVERED,
    toolId: "0193a5e0-7b1c-7d2e-8f3a-0000000000f3",
    toolName: "read_file",
    upstreamId: "0193a5e0-7b1c-7d2e-8f3a-0000000000f4",
    upstreamNameAtEvent: "files",
    oldDescriptionHash: Buffer.alloc(0),
    newDescriptionHash: Buffer.alloc(32, 1),
    oldSchemaHash: Buffer.alloc(0),
    newSchemaHash: Buffer.alloc(32, 2),
    detectedBy: ToolChangeDetector.TOOL_CHANGE_DETECTOR_SYNC_JOB,
    scanFindings: [],
    actorUserId: "",
    toolHeld: true,
    configVersion: 8n,
    actorIp: "",
    ...overrides,
  };
}

interface IEventOverrides {
  topic?: string;
  eventType?: string;
  schemaVersion?: number;
  payload?: Uint8Array;
}

function anEvent(overrides: IEventOverrides = {}): OutboxEvent {
  return OutboxEvent.restore({
    id: EVENT_ID,
    stream: EventStream.create(WORKSPACE, overrides.topic ?? CONFIG_CHANGES_TOPIC),
    eventType: overrides.eventType ?? "key.revoked",
    schemaVersion: overrides.schemaVersion ?? 1,
    payload: overrides.payload ?? encodeConfigChanged(configChanged()),
    createdAt: CREATED_AT,
    attempts: 0,
  });
}

function aToolEvent(message: ToolChanged = toolChanged()): OutboxEvent {
  return anEvent({
    topic: TOOL_CHANGES_TOPIC,
    eventType: "tool.discovered",
    payload: encodeToolChanged(message),
  });
}

function encodedValue(event: OutboxEvent, producedAt: Date = PRODUCED_AT): Uint8Array {
  const result = encoder.encode(event, producedAt);
  if (result.outcome !== "encoded") {
    throw new Error(`expected an encoded event, got ${result.reason}`);
  }
  return result.value;
}

// The summary is padded until the whole envelope has exactly the wanted size.
function eventOfSize(bytes: number): OutboxEvent {
  const withSummary = (length: number): OutboxEvent =>
    anEvent({ payload: encodeConfigChanged(configChanged({ summary: "a".repeat(length) })) });
  const probe = 900_000;
  const overhead = encodedValue(withSummary(probe)).length - probe;
  return withSummary(bytes - overhead);
}

const failedWith = (reason: string): { outcome: string; reason: string } => ({
  outcome: "failed",
  reason,
});

describe("ProtobufEnvelopeEncoder", () => {
  it("refuses a topic outside the allowlist with unknown_topic", () => {
    for (const topic of ["vf.usage-events.v1", "constructor", "toString", "__proto__"]) {
      expect(encoder.encode(anEvent({ topic }), PRODUCED_AT)).toEqual(
        failedWith(RelayFailureReasons.UNKNOWN_TOPIC),
      );
    }
  });

  it("gives payload_unreadable for bytes that do not decode", () => {
    const payload = new Uint8Array([0xff, 0xff, 0xff]);

    for (const topic of [CONFIG_CHANGES_TOPIC, TOOL_CHANGES_TOPIC]) {
      expect(encoder.encode(anEvent({ topic, payload }), PRODUCED_AT)).toEqual(
        failedWith(RelayFailureReasons.PAYLOAD_UNREADABLE),
      );
    }
  });

  it("gives payload_unreadable for a payload with a field this build does not know", () => {
    const unknown = Buffer.from(UNKNOWN_FIELD);
    const config = Buffer.concat([encodeConfigChanged(configChanged()), unknown]);
    const tool = Buffer.concat([encodeToolChanged(toolChanged()), unknown]);
    const toolEvent = anEvent({
      topic: TOOL_CHANGES_TOPIC,
      eventType: "tool.discovered",
      payload: tool,
    });

    for (const event of [anEvent({ payload: config }), toolEvent]) {
      expect(encoder.encode(event, PRODUCED_AT)).toEqual(
        failedWith(RelayFailureReasons.PAYLOAD_UNREADABLE),
      );
    }
  });

  it("gives payload_unreadable when change_type and event_type disagree", () => {
    const event = anEvent({ eventType: "key.created" });

    expect(encoder.encode(event, PRODUCED_AT)).toEqual(
      failedWith(RelayFailureReasons.PAYLOAD_UNREADABLE),
    );
  });

  it("gives payload_unreadable for a ToolChanged with an unset change_type", () => {
    const unset = toolChanged({ changeType: ToolChangeType.TOOL_CHANGE_TYPE_UNSPECIFIED });

    expect(encoder.encode(aToolEvent(unset), PRODUCED_AT)).toEqual(
      failedWith(RelayFailureReasons.PAYLOAD_UNREADABLE),
    );
  });

  it("gives payload_unreadable when a tool event's change_type and event_type disagree", () => {
    const rejected = toolChanged({ changeType: ToolChangeType.TOOL_CHANGE_TYPE_REJECTED });
    const named = (eventType: string): OutboxEvent =>
      anEvent({ topic: TOOL_CHANGES_TOPIC, eventType, payload: encodeToolChanged(rejected) });

    for (const eventType of ["tool.approved", "key.revoked", "tool.unknown", ""]) {
      expect(encoder.encode(named(eventType), PRODUCED_AT)).toEqual(
        failedWith(RelayFailureReasons.PAYLOAD_UNREADABLE),
      );
    }
    expect(encoder.encode(named("tool.rejected"), PRODUCED_AT).outcome).toBe("encoded");
  });

  it("never throws for a row that cannot be written as an envelope", () => {
    expect(encoder.encode(anEvent({ schemaVersion: -1 }), PRODUCED_AT)).toEqual(
      failedWith(RelayFailureReasons.PAYLOAD_UNREADABLE),
    );
  });

  it("accepts an envelope of exactly 1,000,000 bytes", () => {
    expect(encodedValue(eventOfSize(MAX_BYTES))).toHaveLength(MAX_BYTES);
  });

  it("gives message_too_large above 1,000,000 bytes", () => {
    const oneByteOver = eventOfSize(MAX_BYTES + 1);

    expect(encoder.encode(oneByteOver, PRODUCED_AT)).toEqual(
      failedWith(RelayFailureReasons.MESSAGE_TOO_LARGE),
    );
  });

  it("fills every envelope field of a ConfigChanged event from the row", () => {
    const envelope = decodeEventEnvelope(encodedValue(anEvent({ schemaVersion: 3 })));

    expect(envelope).toMatchObject({
      eventId: EVENT_ID,
      eventType: "key.revoked",
      schemaVersion: 3,
      workspaceId: WORKSPACE.value,
      occurredAt: { seconds: BigInt(Date.parse("2026-12-29T10:00:00Z") / 1000), nanos: 250e6 },
      producedAt: { seconds: BigInt(Date.parse("2026-12-29T10:00:01Z") / 1000), nanos: 500e6 },
      producer: { service: "control-plane", instanceId: "relay-1", buildVersion: "1.2.3" },
      correlationId: "",
      causationId: "",
      configChanged: configChanged(),
    });
    expect(envelope.toolChanged).toBeUndefined();
  });

  it("fills every envelope field of a ToolChanged event from the row", () => {
    const envelope = decodeEventEnvelope(encodedValue(aToolEvent()));

    expect(envelope).toMatchObject({
      eventId: EVENT_ID,
      eventType: "tool.discovered",
      schemaVersion: 1,
      workspaceId: WORKSPACE.value,
      occurredAt: { seconds: BigInt(Date.parse("2026-12-29T10:00:00Z") / 1000), nanos: 250e6 },
      producedAt: { seconds: BigInt(Date.parse("2026-12-29T10:00:01Z") / 1000), nanos: 500e6 },
      producer: { service: "control-plane", instanceId: "relay-1", buildVersion: "1.2.3" },
      correlationId: "",
      causationId: "",
      toolChanged: toolChanged(),
    });
    expect(envelope.configChanged).toBeUndefined();
  });

  it("event_id is the row id and stays the same when the event is encoded again", () => {
    const event = anEvent();

    const first = decodeEventEnvelope(encodedValue(event, PRODUCED_AT));
    const again = decodeEventEnvelope(encodedValue(event, new Date("2026-12-29T11:00:00Z")));

    expect(first.eventId).toBe(EVENT_ID);
    expect(again.eventId).toBe(EVENT_ID);
    expect(again.producedAt).not.toEqual(first.producedAt);
  });

  it("leaves trace_id and span_id empty and invents none", () => {
    for (const event of [anEvent(), aToolEvent()]) {
      const envelope = decodeEventEnvelope(encodedValue(event));

      expect(envelope.traceId).toBe("");
      expect(envelope.spanId).toBe("");
    }
  });
});
