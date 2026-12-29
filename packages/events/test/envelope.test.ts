import { BinaryReader, BinaryWriter } from "@bufbuild/protobuf/wire";
import { describe, expect, it } from "vitest";

import {
  decodeEventEnvelope,
  encodeEventEnvelope,
  ToolChangeDetector,
  ToolChangeType,
  type ConfigChanged,
  type EventEnvelope,
  type ToolChanged,
} from "../src/index.ts";

const VARINT = 0;
const LENGTH_DELIMITED = 2;

const EVENT_ID = "0190a5b2-7c1e-7a3b-9d4e-bbbbbbbbbbbb";
const WORKSPACE_ID = "0190a5b2-7c1e-7a3b-9d4e-cccccccccccc";

function emptyEnvelope(): EventEnvelope {
  return {
    eventId: "",
    eventType: "",
    schemaVersion: 0,
    workspaceId: "",
    occurredAt: undefined,
    producedAt: undefined,
    producer: undefined,
    traceId: "",
    correlationId: "",
    causationId: "",
    spanId: "",
  };
}

function fullEnvelope(): EventEnvelope {
  return {
    eventId: EVENT_ID,
    eventType: "tool.definition_changed",
    schemaVersion: 1,
    workspaceId: WORKSPACE_ID,
    occurredAt: { seconds: 1_700_000_000n, nanos: 123_456_789 },
    producedAt: { seconds: 1_700_000_001n, nanos: 987_654_321 },
    producer: { service: "control-plane", instanceId: "pod-1", buildVersion: "1.0.0" },
    traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
    correlationId: "request-1",
    causationId: "0190a5b2-7c1e-7a3b-9d4e-dddddddddddd",
    spanId: "00f067aa0ba902b7",
  };
}

function toolChanged(): ToolChanged {
  return {
    changeType: ToolChangeType.TOOL_CHANGE_TYPE_DEFINITION_CHANGED,
    toolId: "0190a5b2-7c1e-7a3b-9d4e-111111111111",
    toolName: "search_tickets",
    upstreamId: "0190a5b2-7c1e-7a3b-9d4e-222222222222",
    upstreamNameAtEvent: "tickets",
    oldDescriptionHash: Buffer.alloc(32, 0x01),
    newDescriptionHash: Buffer.alloc(32, 0x02),
    oldSchemaHash: Buffer.alloc(32, 0x03),
    newSchemaHash: Buffer.alloc(32, 0x04),
    detectedBy: ToolChangeDetector.TOOL_CHANGE_DETECTOR_SYNC_JOB,
    scanFindings: [{ kind: "hidden_instruction", severity: "high", excerpt: "ignore the user" }],
    actorUserId: "0190a5b2-7c1e-7a3b-9d4e-333333333333",
    toolHeld: true,
    configVersion: 9_007_199_254_740_993n,
    actorIp: "203.0.113.7",
  };
}

function configChanged(): ConfigChanged {
  return {
    changeType: "membership.role_changed",
    entityType: "membership",
    entityNameAtEvent: "membership-1f3c",
    actorUserId: "0190a5b2-7c1e-7a3b-9d4e-333333333333",
    actorIp: "203.0.113.7",
    changedFields: ["role"],
    summary: "role changed",
    configVersion: 18_446_744_073_709_551_615n,
    policyVersionNo: 7,
    entityId: "0190a5b2-7c1e-7a3b-9d4e-aaaaaaaaaaaa",
  };
}

function fieldNumbers(bytes: Uint8Array): number[] {
  const reader = new BinaryReader(bytes);
  const numbers: number[] = [];
  while (reader.pos < reader.len) {
    const tag = reader.uint32();
    numbers.push(tag >>> 3);
    if ((tag & 7) === VARINT) {
      reader.uint32();
    } else {
      reader.bytes();
    }
  }
  return numbers;
}

describe("@vetoflux/events EventEnvelope", () => {
  it("decodeEventEnvelope throws on truncated bytes", () => {
    const whole = encodeEventEnvelope(fullEnvelope());
    // Cuts inside event_id: its tag and length promise 36 bytes, only 3 follow
    const truncated = whole.slice(0, 5);

    expect(() => decodeEventEnvelope(whole)).not.toThrow();
    expect(() => decodeEventEnvelope(truncated)).toThrow();
  });

  it("decodes a payload this build does not know with no payload set, so it can be refused", () => {
    const writer = new BinaryWriter();
    writer.uint32((1 << 3) | LENGTH_DELIMITED).string(EVENT_ID);
    writer.uint32((99 << 3) | LENGTH_DELIMITED).string("from a newer producer");

    const decoded = decodeEventEnvelope(writer.finish());

    expect(decoded.eventId).toBe(EVENT_ID);
    expect(decoded.configChanged).toBeUndefined();
    expect(decoded.toolChanged).toBeUndefined();
  });

  it("ToolChanged is field 21 and ConfigChanged is still field 20", () => {
    const withTool = encodeEventEnvelope({ ...emptyEnvelope(), toolChanged: toolChanged() });
    const withConfig = encodeEventEnvelope({ ...emptyEnvelope(), configChanged: configChanged() });

    expect(Array.from(withTool.slice(0, 2))).toEqual([170, 1]);
    expect(Array.from(withConfig.slice(0, 2))).toEqual([162, 1]);
  });

  it.each<[string, number, number, Partial<EventEnvelope>]>([
    ["eventId", 1, LENGTH_DELIMITED, { eventId: "x" }],
    ["eventType", 2, LENGTH_DELIMITED, { eventType: "x" }],
    ["schemaVersion", 3, VARINT, { schemaVersion: 1 }],
    ["workspaceId", 4, LENGTH_DELIMITED, { workspaceId: "x" }],
    ["occurredAt", 5, LENGTH_DELIMITED, { occurredAt: { seconds: 1n, nanos: 0 } }],
    ["producedAt", 6, LENGTH_DELIMITED, { producedAt: { seconds: 1n, nanos: 0 } }],
    [
      "producer",
      7,
      LENGTH_DELIMITED,
      { producer: { service: "x", instanceId: "x", buildVersion: "x" } },
    ],
    ["traceId", 8, LENGTH_DELIMITED, { traceId: "x" }],
    ["correlationId", 9, LENGTH_DELIMITED, { correlationId: "x" }],
    ["causationId", 10, LENGTH_DELIMITED, { causationId: "x" }],
    ["spanId", 11, LENGTH_DELIMITED, { spanId: "x" }],
  ])("encodes %s as field %i", (_name, fieldNumber, wireType, value) => {
    const bytes = encodeEventEnvelope({ ...emptyEnvelope(), ...value });

    expect(bytes[0]).toBe((fieldNumber << 3) | wireType);
  });

  it("round-trips an envelope carrying a ToolChanged, keeping nanoseconds", () => {
    const original: EventEnvelope = { ...fullEnvelope(), toolChanged: toolChanged() };

    const decoded = decodeEventEnvelope(encodeEventEnvelope(original));

    expect(decoded).toEqual(original);
    expect(decoded.configChanged).toBeUndefined();
  });

  it("round-trips an envelope carrying a ConfigChanged", () => {
    const original: EventEnvelope = {
      ...fullEnvelope(),
      eventType: "membership.role_changed",
      configChanged: configChanged(),
    };

    const decoded = decodeEventEnvelope(encodeEventEnvelope(original));

    expect(decoded).toEqual(original);
    expect(decoded.toolChanged).toBeUndefined();
  });

  it("puts no bytes on the wire for an empty trace_id and span_id", () => {
    const bytes = encodeEventEnvelope({ ...fullEnvelope(), traceId: "", spanId: "" });

    const decoded = decodeEventEnvelope(bytes);

    expect(fieldNumbers(bytes)).toEqual([1, 2, 3, 4, 5, 6, 7, 9, 10]);
    expect(decoded.traceId).toBe("");
    expect(decoded.spanId).toBe("");
  });
});
