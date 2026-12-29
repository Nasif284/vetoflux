import { describe, expect, it } from "vitest";
import {
  isBrokerWide,
  RELAY_FAILURE_REASON_VALUES,
  RelayFailureReasons,
} from "./relay-failure-reason.enum.ts";

describe("RelayFailureReasons", () => {
  it("has exactly the reasons the last_error column may hold", () => {
    expect(RelayFailureReasons).toEqual({
      KAFKA_UNAVAILABLE: "kafka_unavailable",
      KAFKA_TIMEOUT: "kafka_timeout",
      NOT_AUTHORIZED: "not_authorized",
      BROKER_NOT_LOCAL: "broker_not_local",
      TOPIC_NOT_AUTHORIZED: "topic_not_authorized",
      TOPIC_MISSING: "topic_missing",
      MESSAGE_TOO_LARGE: "message_too_large",
      KAFKA_REJECTED: "kafka_rejected",
      UNKNOWN_TOPIC: "unknown_topic",
      PAYLOAD_UNREADABLE: "payload_unreadable",
    });
    expect([...RELAY_FAILURE_REASON_VALUES].sort()).toEqual(
      Object.values(RelayFailureReasons).sort(),
    );
  });

  it.each([
    "topic_not_authorized",
    "topic_missing",
    "message_too_large",
    "kafka_rejected",
    "unknown_topic",
    "payload_unreadable",
  ] as const)("stops only the stream for %s", (reason) => {
    expect(isBrokerWide(reason)).toBe(false);
  });

  it.each(["kafka_unavailable", "kafka_timeout", "not_authorized", "broker_not_local"] as const)(
    "pauses every stream for %s",
    (reason) => {
      expect(isBrokerWide(reason)).toBe(true);
    },
  );
});
