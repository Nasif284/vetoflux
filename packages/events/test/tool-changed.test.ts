import { describe, expect, it } from "vitest";

import {
  decodeToolChanged,
  encodeToolChanged,
  TOOL_CHANGED_SCHEMA_VERSION,
  TOOL_CHANGES_TOPIC,
  ToolChangeDetector,
  ToolChangeType,
  type ToolChanged,
} from "../src/index.ts";

const VARINT = 0;
const LENGTH_DELIMITED = 2;

const HASH_FIELDS = [
  "oldDescriptionHash",
  "newDescriptionHash",
  "oldSchemaHash",
  "newSchemaHash",
] as const;

function emptyMessage(): ToolChanged {
  return {
    changeType: ToolChangeType.TOOL_CHANGE_TYPE_UNSPECIFIED,
    toolId: "",
    toolName: "",
    upstreamId: "",
    upstreamNameAtEvent: "",
    oldDescriptionHash: Buffer.alloc(0),
    newDescriptionHash: Buffer.alloc(0),
    oldSchemaHash: Buffer.alloc(0),
    newSchemaHash: Buffer.alloc(0),
    detectedBy: ToolChangeDetector.TOOL_CHANGE_DETECTOR_UNSPECIFIED,
    scanFindings: [],
    actorUserId: "",
    toolHeld: false,
    configVersion: 0n,
    actorIp: "",
  };
}

function everyFieldSet(): ToolChanged {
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

describe("@vetoflux/events ToolChanged", () => {
  it("names the tool-changes topic and schema version", () => {
    expect(TOOL_CHANGES_TOPIC).toBe("vf.tool-changes.v1");
    expect(TOOL_CHANGED_SCHEMA_VERSION).toBe(1);
  });

  it("ToolChanged round-trips with 32-byte hashes", () => {
    const original = everyFieldSet();

    const decoded = decodeToolChanged(encodeToolChanged(original));

    expect(decoded).toEqual(original);
    for (const field of HASH_FIELDS) {
      expect(decoded[field]).toHaveLength(32);
      expect(decoded[field].equals(original[field])).toBe(true);
    }
  });

  it("decodes an empty message to UNSPECIFIED change type and detector, not a real value", () => {
    const decoded = decodeToolChanged(new Uint8Array(0));

    expect(decoded.changeType).toBe(ToolChangeType.TOOL_CHANGE_TYPE_UNSPECIFIED);
    expect(decoded.detectedBy).toBe(ToolChangeDetector.TOOL_CHANGE_DETECTOR_UNSPECIFIED);
  });

  it("numbers the change types as the proto does", () => {
    expect(ToolChangeType).toEqual({
      TOOL_CHANGE_TYPE_UNSPECIFIED: 0,
      TOOL_CHANGE_TYPE_DISCOVERED: 1,
      TOOL_CHANGE_TYPE_DEFINITION_CHANGED: 2,
      TOOL_CHANGE_TYPE_APPROVED: 3,
      TOOL_CHANGE_TYPE_REJECTED: 4,
      TOOL_CHANGE_TYPE_REMOVED: 5,
      UNRECOGNIZED: -1,
    });
  });

  it("numbers the detectors as the proto does", () => {
    expect(ToolChangeDetector).toEqual({
      TOOL_CHANGE_DETECTOR_UNSPECIFIED: 0,
      TOOL_CHANGE_DETECTOR_GATEWAY: 1,
      TOOL_CHANGE_DETECTOR_SYNC_JOB: 2,
      TOOL_CHANGE_DETECTOR_PERSON: 3,
      UNRECOGNIZED: -1,
    });
  });

  it.each<[string, number, number, Partial<ToolChanged>]>([
    ["changeType", 1, VARINT, { changeType: ToolChangeType.TOOL_CHANGE_TYPE_DISCOVERED }],
    ["toolId", 2, LENGTH_DELIMITED, { toolId: "x" }],
    ["toolName", 3, LENGTH_DELIMITED, { toolName: "x" }],
    ["upstreamId", 4, LENGTH_DELIMITED, { upstreamId: "x" }],
    ["upstreamNameAtEvent", 5, LENGTH_DELIMITED, { upstreamNameAtEvent: "x" }],
    ["oldDescriptionHash", 6, LENGTH_DELIMITED, { oldDescriptionHash: Buffer.alloc(32, 1) }],
    ["newDescriptionHash", 7, LENGTH_DELIMITED, { newDescriptionHash: Buffer.alloc(32, 1) }],
    ["oldSchemaHash", 8, LENGTH_DELIMITED, { oldSchemaHash: Buffer.alloc(32, 1) }],
    ["newSchemaHash", 9, LENGTH_DELIMITED, { newSchemaHash: Buffer.alloc(32, 1) }],
    ["detectedBy", 10, VARINT, { detectedBy: ToolChangeDetector.TOOL_CHANGE_DETECTOR_GATEWAY }],
    [
      "scanFindings",
      11,
      LENGTH_DELIMITED,
      { scanFindings: [{ kind: "x", severity: "x", excerpt: "x" }] },
    ],
    ["actorUserId", 12, LENGTH_DELIMITED, { actorUserId: "x" }],
    ["toolHeld", 13, VARINT, { toolHeld: true }],
    ["configVersion", 14, VARINT, { configVersion: 1n }],
    ["actorIp", 15, LENGTH_DELIMITED, { actorIp: "x" }],
  ])("encodes %s as field %i", (_name, fieldNumber, wireType, value) => {
    const bytes = encodeToolChanged({ ...emptyMessage(), ...value });

    expect(bytes[0]).toBe((fieldNumber << 3) | wireType);
  });
});
