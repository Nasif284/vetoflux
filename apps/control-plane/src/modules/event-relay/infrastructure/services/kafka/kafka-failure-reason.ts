import { findErrorBy, TimeoutError } from "@platformatic/kafka";
import {
  RelayFailureReasons,
  type RelayFailureReason,
} from "../../../domain/enums/relay-failure-reason.enum.ts";

// The broker no longer accepts this producer's sequence numbers; only a new producer helps.
const FATAL_PRODUCER_ERRORS = [
  "UNKNOWN_PRODUCER_ID",
  "OUT_OF_ORDER_SEQUENCE_NUMBER",
  "INVALID_PRODUCER_EPOCH",
  "PRODUCER_FENCED",
  "INVALID_PRODUCER_ID_MAPPING",
];

const REFUSED_LOGIN_OR_RIGHTS = ["SASL_AUTHENTICATION_FAILED", "CLUSTER_AUTHORIZATION_FAILED"];
const TOO_LARGE = ["MESSAGE_TOO_LARGE", "RECORD_LIST_TOO_LARGE"];
const TOO_FEW_REPLICAS = ["NOT_ENOUGH_REPLICAS", "NOT_ENOUGH_REPLICAS_AFTER_APPEND"];

export class BrokerNotLocalError extends Error {
  override readonly name = "BrokerNotLocalError";
}

export function failureReasonOf(error: unknown): RelayFailureReason {
  if (error instanceof BrokerNotLocalError) {
    return RelayFailureReasons.BROKER_NOT_LOCAL;
  }
  // Broker answers come before network errors: a refused password arrives inside a network error.
  if (
    hasBrokerError(error, REFUSED_LOGIN_OR_RIGHTS) ||
    hasClientError(error, "PLT_KFK_AUTHENTICATION")
  ) {
    return RelayFailureReasons.NOT_AUTHORIZED;
  }
  if (hasBrokerError(error, ["TOPIC_AUTHORIZATION_FAILED"])) {
    return RelayFailureReasons.TOPIC_NOT_AUTHORIZED;
  }
  if (hasBrokerError(error, TOO_LARGE)) {
    return RelayFailureReasons.MESSAGE_TOO_LARGE;
  }
  if (hasBrokerError(error, ["UNKNOWN_TOPIC_OR_PARTITION"])) {
    return RelayFailureReasons.TOPIC_MISSING;
  }
  if (hasBrokerError(error, [...TOO_FEW_REPLICAS, ...FATAL_PRODUCER_ERRORS])) {
    return RelayFailureReasons.KAFKA_UNAVAILABLE;
  }
  if (hasBrokerError(error, ["REQUEST_TIMED_OUT"]) || hasTimeout(error)) {
    return RelayFailureReasons.KAFKA_TIMEOUT;
  }
  if (hasClientError(error, "PLT_KFK_NETWORK")) {
    return RelayFailureReasons.KAFKA_UNAVAILABLE;
  }
  // An unknown refusal stops one stream only, so one bad event cannot stop every workspace.
  return RelayFailureReasons.KAFKA_REJECTED;
}

export function isFatalProducerError(error: unknown): boolean {
  return hasBrokerError(error, FATAL_PRODUCER_ERRORS);
}

function hasBrokerError(error: unknown, ids: readonly string[]): boolean {
  return error instanceof Error && ids.some((id) => findErrorBy(error, "apiId", id) !== null);
}

function hasClientError(error: unknown, code: string): boolean {
  return error instanceof Error && findErrorBy(error, "code", code) !== null;
}

// By class, because the library gives its TimeoutError the code of a network error.
function hasTimeout(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const nested: unknown[] = error instanceof AggregateError ? error.errors : [];
  return error instanceof TimeoutError || [...nested, error.cause].some(hasTimeout);
}
