import { describe, expect, it } from "vitest";

import { ConfigChanged as GeneratedConfigChanged } from "../gen/ts/vetoflux/events/v1/config_changed.js";
import {
  CONFIG_CHANGED_SCHEMA_VERSION,
  CONFIG_CHANGES_TOPIC,
  decodeConfigChanged,
  encodeConfigChanged,
  type ConfigChanged,
} from "../src/index.ts";

const MAX_UINT64 = 18446744073709551615n;

function everyFieldSet(): ConfigChanged {
  return {
    changeType: "membership.role_changed",
    entityType: "membership",
    entityNameAtEvent: "membership-1f3c",
    actorUserId: "0190a5b2-7c1e-7a3b-9d4e-5f6a7b8c9d0e",
    actorIp: "203.0.113.7",
    changedFields: ["role", "updated_at"],
    summary: "Member role changed.",
    configVersion: MAX_UINT64,
    policyVersionNo: 7,
    entityId: "0190a5b2-7c1e-7a3b-9d4e-aaaaaaaaaaaa",
  };
}

describe("@vetoflux/events public API", () => {
  it("names the config-changes topic and schema version", () => {
    expect(CONFIG_CHANGES_TOPIC).toBe("vf.config-changes.v1");
    expect(CONFIG_CHANGED_SCHEMA_VERSION).toBe(1);
  });

  it("decodeConfigChanged returns what encodeConfigChanged was given, with every field set", () => {
    const original = everyFieldSet();

    const decoded = decodeConfigChanged(encodeConfigChanged(original));

    expect(decoded).toEqual(original);
    expect(decoded.configVersion).toBe(MAX_UINT64);
  });

  it("encodes to bytes the generated decoder reads to the same message", () => {
    const original = everyFieldSet();

    const viaGenerated = GeneratedConfigChanged.decode(encodeConfigChanged(original));

    expect(decodeConfigChanged(encodeConfigChanged(original))).toEqual(viaGenerated);
  });

  it("round-trips a message with empty actor and no changed fields", () => {
    const original: ConfigChanged = {
      ...everyFieldSet(),
      actorUserId: "",
      actorIp: "",
      changedFields: [],
      configVersion: 0n,
      policyVersionNo: 0,
    };

    expect(decodeConfigChanged(encodeConfigChanged(original))).toEqual(original);
  });

  it("returns a Uint8Array", () => {
    expect(encodeConfigChanged(everyFieldSet())).toBeInstanceOf(Uint8Array);
  });
});
