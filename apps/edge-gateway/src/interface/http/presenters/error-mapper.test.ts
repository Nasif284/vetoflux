import { DomainError, ERROR_CODES, ErrorCodes, type ErrorCode } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { toErrorAnswer } from "./error-mapper.ts";

const REQUEST_ID = "request-1";
const HIDDEN = "hidden-detail-marker";

function answerOf(status: number, code: ErrorCode, message: unknown = expect.any(String)) {
  return {
    status,
    body: {
      error: {
        code,
        message,
        rule_id: null,
        request_id: REQUEST_ID,
        retryable: ERROR_CODES[code].retryable ?? false,
      },
    },
  };
}

function fastifyError(code: string, statusCode: number): Error {
  return Object.assign(new Error(`${HIDDEN} message`, { cause: new Error(HIDDEN) }), {
    code,
    statusCode,
  });
}

describe("toErrorAnswer", () => {
  it.each([
    [EdgeGatewayErrors.agentKeyInvalid(), 401],
    [EdgeGatewayErrors.upstreamNotGranted(), 403],
    [EdgeGatewayErrors.gatewayUnavailable(new Error(HIDDEN)), 503],
    [new DomainError(ErrorCodes.NOT_FOUND, "Nothing here."), 404],
  ])("answers a DomainError with its own code and message (%s)", (error, status) => {
    const answer = toErrorAnswer(error, REQUEST_ID);

    expect(answer).toStrictEqual(answerOf(status, error.code, error.message));
    expect(JSON.stringify(answer)).not.toContain(HIDDEN);
  });

  it("marks GATEWAY_UNAVAILABLE as retryable", () => {
    const answer = toErrorAnswer(EdgeGatewayErrors.gatewayUnavailable(), REQUEST_ID);

    expect(answer.body.error.retryable).toBe(true);
  });

  it("tells the agent not to repeat a call that may have run", () => {
    const answer = toErrorAnswer(EdgeGatewayErrors.callAnswerDropped(), REQUEST_ID);

    expect(answer).toMatchObject({ status: 503, body: { error: { retryable: false } } });
  });

  it("answers 413 for a body that is too large", () => {
    const answer = toErrorAnswer(fastifyError("FST_ERR_CTP_BODY_TOO_LARGE", 413), REQUEST_ID);

    expect(answer).toStrictEqual(answerOf(413, ErrorCodes.PAYLOAD_TOO_LARGE));
    expect(JSON.stringify(answer)).not.toContain(HIDDEN);
  });

  it.each([
    ["FST_ERR_CTP_INVALID_JSON_BODY", 400],
    ["FST_ERR_CTP_EMPTY_JSON_BODY", 400],
    ["FST_ERR_BAD_URL", 400],
    ["FST_ERR_CTP_INVALID_MEDIA_TYPE", 415],
    ["FST_ERR_MAX_PARAM_LENGTH", 414],
  ])("answers 400 for %s", (code, statusCode) => {
    const answer = toErrorAnswer(fastifyError(code, statusCode), REQUEST_ID);

    expect(answer).toStrictEqual(answerOf(400, ErrorCodes.VALIDATION_FAILED));
    expect(JSON.stringify(answer)).not.toContain(HIDDEN);
  });

  it.each([
    ["a Fastify 5xx", fastifyError("FST_ERR_REP_SERIALIZATION", 500)],
    ["a plain Error", new Error(HIDDEN, { cause: new Error(HIDDEN) })],
    ["a 400 without a Fastify code", Object.assign(new Error(HIDDEN), { statusCode: 400 })],
    ["a 400 with another code", fastifyError("ECONNRESET", 400)],
    ["a thrown string", HIDDEN],
    ["null", null],
    ["undefined", undefined],
  ])("fails closed with 503 for %s", (_name, error) => {
    const answer = toErrorAnswer(error, REQUEST_ID);

    expect(answer).toStrictEqual(answerOf(503, ErrorCodes.GATEWAY_UNAVAILABLE));
    expect(JSON.stringify(answer)).not.toContain(HIDDEN);
  });

  it("fails closed with 503 for a DomainError whose code has no HTTP status", () => {
    const error = new DomainError(ErrorCodes.TOOL_HELD, "Held.", { cause: new Error(HIDDEN) });

    const answer = toErrorAnswer(error, REQUEST_ID);

    expect(answer).toStrictEqual(answerOf(503, ErrorCodes.GATEWAY_UNAVAILABLE));
    expect(JSON.stringify(answer)).not.toContain(HIDDEN);
  });
});
