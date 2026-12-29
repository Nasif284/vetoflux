export const RelayFailureReasons = Object.freeze({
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
} as const);

export type RelayFailureReason = (typeof RelayFailureReasons)[keyof typeof RelayFailureReasons];

export const RELAY_FAILURE_REASON_VALUES: readonly RelayFailureReason[] = Object.freeze(
  Object.values(RelayFailureReasons),
);

const BROKER_WIDE: ReadonlySet<RelayFailureReason> = new Set([
  RelayFailureReasons.KAFKA_UNAVAILABLE,
  RelayFailureReasons.KAFKA_TIMEOUT,
  RelayFailureReasons.NOT_AUTHORIZED,
  RelayFailureReasons.BROKER_NOT_LOCAL,
]);

/** True when the next stream would most likely fail for the same reason. */
export function isBrokerWide(reason: RelayFailureReason): boolean {
  return BROKER_WIDE.has(reason);
}
