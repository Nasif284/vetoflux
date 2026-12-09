import { BinaryWriter } from "@bufbuild/protobuf/wire";
import { describe, expect, it } from "vitest";

import { ConfigChanged } from "../gen/ts/vetoflux/events/v1/config_changed.js";
import { EventEnvelope } from "../gen/ts/vetoflux/events/v1/envelope.js";

const MAX_UINT64 = 18446744073709551615n;

function roleChangedExample(): ConfigChanged {
  return ConfigChanged.fromPartial({
    changeType: "membership.role_changed",
    entityType: "membership",
    entityNameAtEvent: "membership-1f3c",
    actorUserId: "0190a5b2-7c1e-7a3b-9d4e-5f6a7b8c9d0e",
    actorIp: "203.0.113.7",
    changedFields: ["role", "updated_at", "created_at"],
    summary: "role changed",
    configVersion: MAX_UINT64,
    policyVersionNo: 7,
    entityId: "0190a5b2-7c1e-7a3b-9d4e-aaaaaaaaaaaa",
  });
}

describe("ConfigChanged", () => {
  it("survives encode then decode with every field set", () => {
    const original = roleChangedExample();

    const decoded = ConfigChanged.decode(ConfigChanged.encode(original).finish());

    expect(decoded).toEqual(original);
    expect(decoded.configVersion).toBe(MAX_UINT64);
    expect(decoded.changedFields).toEqual(["role", "updated_at", "created_at"]);
  });

  it("is kept intact inside an EventEnvelope payload", () => {
    const configChanged = roleChangedExample();
    const original = EventEnvelope.fromPartial({
      eventId: "0190a5b2-7c1e-7a3b-9d4e-bbbbbbbbbbbb",
      eventType: "config.changed",
      schemaVersion: 1,
      workspaceId: "0190a5b2-7c1e-7a3b-9d4e-cccccccccccc",
      occurredAt: { seconds: 1_700_000_000n, nanos: 5 },
      producedAt: { seconds: 1_700_000_001n, nanos: 6 },
      producer: { service: "control-plane", instanceId: "i-1", buildVersion: "1.0.0" },
      traceId: "trace",
      spanId: "span",
      configChanged,
    });

    const decoded = EventEnvelope.decode(EventEnvelope.encode(original).finish());

    expect(decoded.configChanged).toEqual(configChanged);
  });

  describe("field numbers (wire compatibility within v1)", () => {
    it("encodes entityId as field 10, length-delimited", () => {
      const bytes = ConfigChanged.encode(ConfigChanged.fromPartial({ entityId: "x" })).finish();

      expect(Array.from(bytes)).toEqual([82, 1, 120]);
    });

    it("encodes changeType as field 1, length-delimited", () => {
      const bytes = ConfigChanged.encode(ConfigChanged.fromPartial({ changeType: "x" })).finish();

      expect(Array.from(bytes)).toEqual([10, 1, 120]);
    });

    it("encodes configVersion as field 8, varint", () => {
      const bytes = ConfigChanged.encode(ConfigChanged.fromPartial({ configVersion: 1n })).finish();

      expect(Array.from(bytes)).toEqual([64, 1]);
    });

    it("encodes the envelope's configChanged as field 20, length-delimited", () => {
      const bytes = EventEnvelope.encode(
        EventEnvelope.fromPartial({ configChanged: ConfigChanged.fromPartial({}) }),
      ).finish();

      expect(Array.from(bytes.slice(0, 2))).toEqual([162, 1]);
    });
  });

  it("decodes bytes from an older producer without entity_id as an empty entityId, so consumers must treat empty as missing", () => {
    const writer = new BinaryWriter();
    writer.uint32(10).string("membership.role_changed");
    writer.uint32(18).string("membership");
    const olderBytes = writer.finish();

    const decoded = ConfigChanged.decode(olderBytes);

    expect(decoded.changeType).toBe("membership.role_changed");
    expect(decoded.entityType).toBe("membership");
    expect(decoded.entityId).toBe("");
  });
});
