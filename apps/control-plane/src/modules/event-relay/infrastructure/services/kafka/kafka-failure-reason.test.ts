import {
  AuthenticationError,
  MultipleErrors,
  NetworkError,
  ProtocolError,
  ResponseError,
  TimeoutError,
  UserError,
} from "@platformatic/kafka";
import { describe, expect, it } from "vitest";
import {
  RelayFailureReasons,
  type RelayFailureReason,
} from "../../../domain/enums/relay-failure-reason.enum.ts";
import { failureReasonOf, isFatalProducerError } from "./kafka-failure-reason.ts";

const FATAL = [
  "UNKNOWN_PRODUCER_ID",
  "OUT_OF_ORDER_SEQUENCE_NUMBER",
  "INVALID_PRODUCER_EPOCH",
  "PRODUCER_FENCED",
  "INVALID_PRODUCER_ID_MAPPING",
];

const protocol = (apiId: string): ProtocolError => new ProtocolError(apiId);
// The shape of a failed produce: every attempt inside one MultipleErrors.
const attempts = (...errors: Error[]): MultipleErrors =>
  new MultipleErrors("failed after retries", errors);

const CASES: [string, RelayFailureReason][] = [
  ["SASL_AUTHENTICATION_FAILED", RelayFailureReasons.NOT_AUTHORIZED],
  ["TOPIC_AUTHORIZATION_FAILED", RelayFailureReasons.TOPIC_NOT_AUTHORIZED],
  ["CLUSTER_AUTHORIZATION_FAILED", RelayFailureReasons.NOT_AUTHORIZED],
  ["UNKNOWN_TOPIC_OR_PARTITION", RelayFailureReasons.TOPIC_MISSING],
  ["MESSAGE_TOO_LARGE", RelayFailureReasons.MESSAGE_TOO_LARGE],
  ["RECORD_LIST_TOO_LARGE", RelayFailureReasons.MESSAGE_TOO_LARGE],
  ["NOT_ENOUGH_REPLICAS", RelayFailureReasons.KAFKA_UNAVAILABLE],
  ["NOT_ENOUGH_REPLICAS_AFTER_APPEND", RelayFailureReasons.KAFKA_UNAVAILABLE],
  ["REQUEST_TIMED_OUT", RelayFailureReasons.KAFKA_TIMEOUT],
  ["INVALID_RECORD", RelayFailureReasons.KAFKA_REJECTED],
  ...FATAL.map((id): [string, RelayFailureReason] => [id, RelayFailureReasons.KAFKA_UNAVAILABLE]),
];

describe("failureReasonOf", () => {
  it.each(CASES)("maps the broker error %s to %s, also when nested", (apiId, reason) => {
    expect(failureReasonOf(protocol(apiId))).toBe(reason);
    expect(failureReasonOf(attempts(protocol(apiId)))).toBe(reason);
    expect(failureReasonOf(new UserError("send failed", { cause: protocol(apiId) }))).toBe(reason);
  });

  it("reads the error of a produce response", () => {
    // Error code 3 is UNKNOWN_TOPIC_OR_PARTITION.
    const error = new ResponseError(0, 11, { "/responses/0": [3, null] }, {});

    expect(failureReasonOf(attempts(error))).toBe(RelayFailureReasons.TOPIC_MISSING);
  });

  it("gives not_authorized for an AuthenticationError", () => {
    expect(failureReasonOf(new AuthenticationError("refused"))).toBe(
      RelayFailureReasons.NOT_AUTHORIZED,
    );
  });

  it("gives not_authorized for a refused login inside a retryable NetworkError", () => {
    const error = new NetworkError("connection failed", {
      cause: new AuthenticationError("refused", {
        cause: protocol("SASL_AUTHENTICATION_FAILED"),
      }),
    });

    expect(failureReasonOf(attempts(error))).toBe(RelayFailureReasons.NOT_AUTHORIZED);
  });

  it("gives kafka_unavailable for a NetworkError", () => {
    const error = new NetworkError("connection refused", { cause: new Error("ECONNREFUSED") });

    expect(failureReasonOf(error)).toBe(RelayFailureReasons.KAFKA_UNAVAILABLE);
    expect(failureReasonOf(attempts(error, error))).toBe(RelayFailureReasons.KAFKA_UNAVAILABLE);
  });

  // The library builds a TimeoutError with the code of a NetworkError, so the code is not enough.
  it("gives kafka_timeout for a TimeoutError", () => {
    const error = new TimeoutError("Request timed out");

    expect(failureReasonOf(error)).toBe(RelayFailureReasons.KAFKA_TIMEOUT);
    expect(failureReasonOf(attempts(error))).toBe(RelayFailureReasons.KAFKA_TIMEOUT);
  });

  it.each([
    ["a plain Error", new Error("made-up")],
    ["a string", "made-up"],
    ["null", null],
    ["undefined", undefined],
    ["a UserError without a cause", new UserError("made-up")],
  ])("gives kafka_rejected for %s, which stops one stream only", (_name, error) => {
    expect(failureReasonOf(error)).toBe(RelayFailureReasons.KAFKA_REJECTED);
  });
});

describe("isFatalProducerError", () => {
  it.each(FATAL)("is true for %s, also when nested", (apiId) => {
    expect(isFatalProducerError(protocol(apiId))).toBe(true);
    expect(isFatalProducerError(attempts(protocol(apiId)))).toBe(true);
  });

  it("is false for every other error", () => {
    const others = [
      protocol("MESSAGE_TOO_LARGE"),
      protocol("NOT_ENOUGH_REPLICAS"),
      new NetworkError("made-up"),
      new TimeoutError("made-up"),
      new AuthenticationError("made-up"),
      new Error("made-up"),
      null,
    ];

    for (const error of others) {
      expect(isFatalProducerError(error)).toBe(false);
    }
  });
});
