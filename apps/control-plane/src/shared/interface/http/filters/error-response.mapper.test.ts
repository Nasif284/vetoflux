import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  NotFoundException,
} from "@nestjs/common";
import { DomainError, VetofluxError, type IErrorDetail } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { toErrorResponse } from "./error-response.mapper.ts";

const REQUEST_ID = "req_current";

const INTERNAL_BODY = {
  statusCode: 500,
  message: "Internal error",
  error: { code: "VF_INTERNAL", ruleId: null, requestId: REQUEST_ID, retryable: false },
};

function fastifyError(code: string, statusCode: number): Error {
  return Object.assign(new Error(`fastify says: ${code} content-type`), { code, statusCode });
}

function sortedKeys(value: object): string[] {
  return Object.keys(value).sort();
}

const BASE_KEYS = ["code", "requestId", "retryable", "ruleId"];

describe("toErrorResponse: unexpected errors", () => {
  it("an unknown Error becomes a generic 500 and leaks neither message nor stack", () => {
    const error = new Error("db password=hunter2 at 10.0.0.5");

    const result = toErrorResponse(error, REQUEST_ID);

    expect(result.status).toBe(500);
    expect(result.unexpected).toBe(true);
    expect(result.body).toEqual(INTERNAL_BODY);
    const serialized = JSON.stringify(result.body);
    expect(serialized).not.toContain("hunter2");
    expect(serialized).not.toContain("10.0.0.5");
    expect(serialized).not.toContain("stack");
    expect(serialized).not.toContain(" at ");
  });

  it.each([
    ["a string", "VF_NOT_FOUND"],
    ["a lookalike object", { code: "VF_NOT_FOUND", statusCode: 404 }],
    ["null", null],
    ["undefined", undefined],
  ])("%s thrown as a non-Error becomes a generic 500", (_label, thrown) => {
    const result = toErrorResponse(thrown, REQUEST_ID);

    expect(result.status).toBe(500);
    expect(result.unexpected).toBe(true);
    expect(result.body).toEqual(INTERNAL_BODY);
  });

  it("a DomainError whose code has no HTTP status becomes a generic 500", () => {
    const result = toErrorResponse(
      new DomainError("VF_APPROVAL_PENDING", "Waiting for approval"),
      REQUEST_ID,
    );

    expect(result.status).toBe(500);
    expect(result.unexpected).toBe(true);
    expect(result.body).toEqual(INTERNAL_BODY);
  });

  it("a VF_INTERNAL DomainError is a caught bug: a generic 500 that keeps its message server-side", () => {
    const result = toErrorResponse(
      new DomainError("VF_INTERNAL", "Invite sign-up ended without redeeming the invite."),
      REQUEST_ID,
    );

    expect(result.status).toBe(500);
    expect(result.unexpected).toBe(true);
    expect(result.body).toEqual(INTERNAL_BODY);
  });

  it("a VetofluxError whose code has no HTTP status becomes a generic 500", () => {
    const result = toErrorResponse(
      new VetofluxError("VF_TOOL_HELD", "Held", { requestId: "other-id" }),
      REQUEST_ID,
    );

    expect(result.status).toBe(500);
    expect(result.unexpected).toBe(true);
    expect(result.body).toEqual(INTERNAL_BODY);
  });

  it("a statusCode on an error with an unknown code is not trusted", () => {
    const unknownCode = fastifyError("FST_ERR_SOMETHING_ELSE", 400);
    const noCode = Object.assign(new Error("bad"), { statusCode: 400 });

    for (const error of [unknownCode, noCode]) {
      const result = toErrorResponse(error, REQUEST_ID);

      expect(result.status).toBe(500);
      expect(result.unexpected).toBe(true);
      expect(result.body).toEqual(INTERNAL_BODY);
    }
  });

  it("Nest HttpExceptions other than NotFoundException are treated as bugs (500)", () => {
    for (const error of [new BadRequestException("x"), new ForbiddenException()]) {
      const result = toErrorResponse(error, REQUEST_ID);

      expect(result.status).toBe(500);
      expect(result.unexpected).toBe(true);
      expect(result.body).toEqual(INTERNAL_BODY);
    }
  });
});

describe("toErrorResponse: known errors", () => {
  it("a DomainError maps to the catalog status with its own message", () => {
    const result = toErrorResponse(new DomainError("VF_NOT_FOUND", "Agent not found"), REQUEST_ID);

    expect(result.status).toBe(404);
    expect(result.unexpected).toBe(false);
    expect(result.body).toEqual({
      statusCode: 404,
      message: "Agent not found",
      error: { code: "VF_NOT_FOUND", ruleId: null, requestId: REQUEST_ID, retryable: false },
    });
    expect(sortedKeys(result.body)).toEqual(["error", "message", "statusCode"]);
    expect(sortedKeys(result.body.error)).toEqual(BASE_KEYS);
  });

  it("a retryable catalog code sets retryable true", () => {
    const result = toErrorResponse(
      new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Database is down"),
      REQUEST_ID,
    );

    expect(result.status).toBe(503);
    expect(result.body.error.retryable).toBe(true);
    expect(result.unexpected).toBe(false);
  });

  it("the cause of a DomainError never reaches the body", () => {
    const error = new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Database is down", {
      cause: new Error("password=hunter2"),
    });

    const result = toErrorResponse(error, REQUEST_ID);

    expect(JSON.stringify(result.body)).not.toContain("hunter2");
  });

  it("validation details are passed through exactly", () => {
    const details = [{ field: "email", rule: "isEmail" }];

    const result = toErrorResponse(
      new DomainError("VF_VALIDATION_FAILED", "Invalid input", { details }),
      REQUEST_ID,
    );

    expect(result.status).toBe(400);
    expect(result.body.error.details).toEqual(details);
    expect(sortedKeys(result.body.error)).toEqual([...BASE_KEYS, "details"].sort());
  });

  it("an error without details has no details key", () => {
    const result = toErrorResponse(
      new DomainError("VF_VALIDATION_FAILED", "Invalid input"),
      REQUEST_ID,
    );

    expect("details" in result.body.error).toBe(false);
  });

  it("a VetofluxError keeps its rule id but uses the current request id", () => {
    const error = new VetofluxError("VF_RATE_LIMITED", "Slow down", {
      requestId: "other-id",
      ruleId: "r1",
    });

    const result = toErrorResponse(error, REQUEST_ID);

    expect(result.status).toBe(429);
    expect(result.unexpected).toBe(false);
    expect(result.body.error.retryable).toBe(true);
    expect(result.body.error.ruleId).toBe("r1");
    expect(result.body.error.requestId).toBe(REQUEST_ID);
    expect(sortedKeys(result.body.error)).toEqual(BASE_KEYS);
  });
});

describe.each([
  [
    "DomainError",
    (details: IErrorDetail[]) =>
      new DomainError("VF_VALIDATION_FAILED", "Invalid input", { details }),
  ],
  [
    "VetofluxError",
    (details: IErrorDetail[]) =>
      new VetofluxError("VF_VALIDATION_FAILED", "Invalid input", {
        requestId: "other-id",
        details,
      }),
  ],
])("toErrorResponse: line and column of a %s", (_name, errorWith) => {
  const detail = { field: "rules.3.expression", rule: "syntax" };

  it("passes both through", () => {
    const result = toErrorResponse(errorWith([{ ...detail, line: 2, column: 7 }]), REQUEST_ID);

    expect(result.body.error.details).toStrictEqual([{ ...detail, line: 2, column: 7 }]);
  });

  it.each([{ line: 2 }, { column: 7 }])(
    "passes %o alone, with no key for the other",
    (position) => {
      const result = toErrorResponse(errorWith([{ ...detail, ...position }]), REQUEST_ID);

      expect(result.body.error.details).toStrictEqual([{ ...detail, ...position }]);
    },
  );

  it("adds no line or column key when neither is given", () => {
    const result = toErrorResponse(errorWith([detail]), REQUEST_ID);

    expect(result.body.error.details).toStrictEqual([detail]);
  });

  it("drops any other property, even one added to the error after it was built", () => {
    const error = errorWith([detail]);
    // The error's own copy already drops extras, so they are put back to test the mapper alone.
    Object.defineProperty(error, "details", {
      value: [{ ...detail, line: 2, column: 7, value: "hunter2-secret" }],
    });

    const result = toErrorResponse(error, REQUEST_ID);

    expect(result.body.error.details).toStrictEqual([{ ...detail, line: 2, column: 7 }]);
    expect(JSON.stringify(result.body)).not.toContain("hunter2-secret");
  });
});

describe("toErrorResponse: Fastify content-parser errors", () => {
  it("a too-large body maps to 413 VF_PAYLOAD_TOO_LARGE", () => {
    const result = toErrorResponse(fastifyError("FST_ERR_CTP_BODY_TOO_LARGE", 413), REQUEST_ID);

    expect(result.status).toBe(413);
    expect(result.unexpected).toBe(false);
    expect(result.body.error.code).toBe("VF_PAYLOAD_TOO_LARGE");
    expect(result.body.error.requestId).toBe(REQUEST_ID);
    expect(sortedKeys(result.body.error)).toEqual(BASE_KEYS);
  });

  it.each([
    ["FST_ERR_CTP_INVALID_JSON_BODY", 400],
    ["FST_ERR_CTP_EMPTY_JSON_BODY", 400],
    ["FST_ERR_CTP_INVALID_CONTENT_LENGTH", 400],
    ["FST_ERR_CTP_INVALID_MEDIA_TYPE", 415],
  ])("%s maps to 400 VF_VALIDATION_FAILED with a fixed safe message", (code, statusCode) => {
    const result = toErrorResponse(fastifyError(code, statusCode), REQUEST_ID);

    expect(result.status).toBe(400);
    expect(result.unexpected).toBe(false);
    expect(result.body.error.code).toBe("VF_VALIDATION_FAILED");
    expect(result.body.message.length).toBeGreaterThan(0);
    expect(result.body.message).not.toContain("content-type");
    expect(result.body.message).not.toContain("Unsupported Media Type");
    expect(result.body.message).not.toContain("fastify");
    expect(sortedKeys(result.body.error)).toEqual(BASE_KEYS);
  });

  it("a parser error that Nest's Fastify adapter wrapped in an HttpException is mapped by its cause", () => {
    const wrapped = new HttpException("fastify says: content-type", 413, {
      cause: fastifyError("FST_ERR_CTP_BODY_TOO_LARGE", 413),
    });

    const result = toErrorResponse(wrapped, REQUEST_ID);

    expect(result.status).toBe(413);
    expect(result.unexpected).toBe(false);
    expect(result.body.error.code).toBe("VF_PAYLOAD_TOO_LARGE");
    expect(result.body.message).not.toContain("fastify");
  });

  it("an aborted request that Nest wrapped as a 400 maps to 400, not a 500 bug", () => {
    const aborted = Object.assign(new Error("aborted"), { code: "ECONNRESET", statusCode: 400 });
    const wrapped = new HttpException("aborted", 400, { cause: aborted });

    const result = toErrorResponse(wrapped, REQUEST_ID);

    expect(result.status).toBe(400);
    expect(result.unexpected).toBe(false);
    expect(result.body.error.code).toBe("VF_VALIDATION_FAILED");
  });

  it("an HttpException whose cause is not an allow-listed parser error stays a 500", () => {
    const wrapped = new HttpException("x", 400, {
      cause: fastifyError("FST_ERR_SOMETHING_ELSE", 400),
    });

    const result = toErrorResponse(wrapped, REQUEST_ID);

    expect(result.status).toBe(500);
    expect(result.unexpected).toBe(true);
    expect(result.body).toEqual(INTERNAL_BODY);
  });
});

describe("toErrorResponse: Fastify router errors", () => {
  it("a malformed URL maps to 400 VF_VALIDATION_FAILED without echoing the path", () => {
    const result = toErrorResponse(fastifyError("FST_ERR_BAD_URL", 400), REQUEST_ID);

    expect(result.status).toBe(400);
    expect(result.unexpected).toBe(false);
    expect(result.body.error.code).toBe("VF_VALIDATION_FAILED");
    expect(result.body.message).not.toContain("fastify");
  });

  it("an over-long path parameter maps to 404 VF_NOT_FOUND", () => {
    const result = toErrorResponse(fastifyError("FST_ERR_MAX_PARAM_LENGTH", 414), REQUEST_ID);

    expect(result.status).toBe(404);
    expect(result.unexpected).toBe(false);
    expect(result.body.error.code).toBe("VF_NOT_FOUND");
    expect(result.body.message).not.toContain("fastify");
  });
});

describe("toErrorResponse: Nest not found", () => {
  it("NotFoundException maps to 404 VF_NOT_FOUND without echoing its message", () => {
    const result = toErrorResponse(
      new NotFoundException("Cannot GET /private?token=abc"),
      REQUEST_ID,
    );

    expect(result.status).toBe(404);
    expect(result.unexpected).toBe(false);
    expect(result.body.error.code).toBe("VF_NOT_FOUND");
    expect(JSON.stringify(result.body)).not.toContain("token");
    expect(JSON.stringify(result.body)).not.toContain("private");
    expect(sortedKeys(result.body.error)).toEqual(BASE_KEYS);
  });
});
