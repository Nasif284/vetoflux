import { describe, it, expect } from "vitest";
import { createLogger } from "./create-logger.ts";
import type { CreateLoggerOptions } from "./create-logger.ts";
import { REDACT_PATHS } from "./redact-paths.ts";

const CENSOR = "[redacted]";
const SECRET = "s3cr3t-value-xyz";

// Collects every line the logger writes, so tests can read the raw text and the parsed JSON.
function makeSink(): { lines: string[]; destination: { write(line: string): void } } {
  const lines: string[] = [];
  return {
    lines,
    destination: {
      write(line: string): void {
        lines.push(line);
      },
    },
  };
}

type Extra = Pick<CreateLoggerOptions, "extraRedactPaths">;

function makeLogger(extra: Extra = {}) {
  const sink = makeSink();
  const logger = createLogger({
    service: "test-service",
    level: "info",
    destination: sink.destination,
    ...extra,
  });
  return { logger, lines: sink.lines };
}

function parseLine(lines: string[], index = 0): Record<string, unknown> {
  const line = lines[index];
  if (line === undefined) {
    throw new Error(`expected a log line at index ${String(index)}`);
  }
  return JSON.parse(line) as Record<string, unknown>;
}

// Reads a nested value from a parsed log line, e.g. dig(entry, "req", "headers", "cookie").
// Own properties only, read through their descriptors, so a key such as "__proto__" can never
// reach Object.prototype.
function dig(value: unknown, ...keys: string[]): unknown {
  let current: unknown = value;
  for (const key of keys) {
    if (typeof current !== "object" || current === null || !Object.hasOwn(current, key)) {
      return undefined;
    }
    current = Object.getOwnPropertyDescriptor(current, key)?.value;
  }
  return current;
}

describe("createLogger", () => {
  it("throws on an unknown log level", () => {
    for (const level of ["verbose", "INFO", "", "warning"]) {
      expect(() => createLogger({ service: "test-service", level }), `level=${level}`).toThrow();
    }

    // Sanity check: every real level is accepted.
    for (const level of ["fatal", "error", "warn", "info", "debug", "trace"]) {
      expect(
        () => createLogger({ service: "test-service", level }),
        `level=${level}`,
      ).not.toThrow();
    }
  });

  it("redacts the authorization header", () => {
    const { logger, lines } = makeLogger();

    logger.info({ req: { headers: { authorization: `Bearer ${SECRET}` } } }, "msg");

    expect(lines).toHaveLength(1);
    expect(dig(parseLine(lines), "req", "headers", "authorization")).toBe(CENSOR);
    expect(lines[0]).not.toContain(SECRET);
  });

  it("redacts cookie and x-vf-service-token headers", () => {
    const { logger, lines } = makeLogger();

    logger.info(
      {
        req: {
          headers: {
            cookie: `session=${SECRET}`,
            "x-vf-service-token": `${SECRET}-service`,
          },
        },
      },
      "msg",
    );

    const entry = parseLine(lines);
    expect(dig(entry, "req", "headers", "cookie")).toBe(CENSOR);
    expect(dig(entry, "req", "headers", "x-vf-service-token")).toBe(CENSOR);
    expect(lines[0]).not.toContain(SECRET);
  });

  it("redacts password, token, api_key and secret at the top level and one level down", () => {
    for (const key of ["password", "token", "api_key", "secret"]) {
      const topLevel = makeLogger();
      topLevel.logger.info({ [key]: SECRET }, "msg");
      expect(dig(parseLine(topLevel.lines), key), `top-level ${key}`).toBe(CENSOR);
      expect(topLevel.lines[0], `top-level ${key}`).not.toContain(SECRET);

      const nested = makeLogger();
      nested.logger.info({ user: { [key]: SECRET } }, "msg");
      expect(dig(parseLine(nested.lines), "user", key), `nested ${key}`).toBe(CENSOR);
      expect(nested.lines[0], `nested ${key}`).not.toContain(SECRET);
    }
  });

  it("redacts tool arguments and prompts (args, arguments, prompt, messages)", () => {
    for (const key of ["args", "arguments", "prompt", "messages"]) {
      const topLevel = makeLogger();
      topLevel.logger.info({ [key]: { text: SECRET } }, "msg");
      expect(dig(parseLine(topLevel.lines), key), `top-level ${key}`).toBe(CENSOR);
      expect(topLevel.lines[0], `top-level ${key}`).not.toContain(SECRET);

      const nested = makeLogger();
      nested.logger.info({ call: { [key]: [{ text: SECRET }] } }, "msg");
      expect(dig(parseLine(nested.lines), "call", key), `nested ${key}`).toBe(CENSOR);
      expect(nested.lines[0], `nested ${key}`).not.toContain(SECRET);
    }
  });

  it("caller options cannot remove the built-in redact paths", () => {
    const { logger, lines } = makeLogger({ extraRedactPaths: ["custom_field"] });

    logger.info(
      {
        custom_field: SECRET,
        password: SECRET,
        req: { headers: { authorization: `Bearer ${SECRET}` } },
      },
      "msg",
    );

    const entry = parseLine(lines);
    expect(dig(entry, "custom_field")).toBe(CENSOR);
    expect(dig(entry, "password")).toBe(CENSOR);
    expect(dig(entry, "req", "headers", "authorization")).toBe(CENSOR);
    expect(lines[0]).not.toContain(SECRET);

    // The exported list is frozen. ES modules are strict mode, so changing it throws TypeError.
    expect(Object.isFrozen(REDACT_PATHS)).toBe(true);
    const mutable = REDACT_PATHS as string[];
    expect(() => {
      mutable.push("extra");
    }).toThrow(TypeError);
    expect(() => {
      mutable.splice(0, mutable.length);
    }).toThrow(TypeError);
    expect(REDACT_PATHS).toContain("password");
    expect(REDACT_PATHS).toContain("req.headers.authorization");

    // A logger created afterwards, with no extra paths, still redacts the built-ins.
    const later = makeLogger();
    later.logger.info({ password: SECRET }, "msg");
    expect(dig(parseLine(later.lines), "password")).toBe(CENSOR);
    expect(later.lines[0]).not.toContain(SECRET);
  });

  it("every line has time, level and service", () => {
    const { logger, lines } = makeLogger();

    logger.info("first");
    logger.warn({ detail: "x" }, "second");
    logger.error("third");

    expect(lines).toHaveLength(3);
    for (let index = 0; index < lines.length; index += 1) {
      const entry = parseLine(lines, index);
      expect(entry["time"], `line ${String(index)} time`).toBeDefined();
      expect(entry["level"], `line ${String(index)} level`).toBeDefined();
      expect(entry["service"], `line ${String(index)} service`).toBe("test-service");
    }
  });

  it("child logger adds request_id, workspace_id, agent_id and trace_id", () => {
    const { logger, lines } = makeLogger();
    const ids = {
      request_id: "req-1",
      workspace_id: "ws-1",
      agent_id: "agent-1",
      trace_id: "trace-1",
    };

    logger.child(ids).info("msg");

    const entry = parseLine(lines);
    expect(entry["request_id"]).toBe("req-1");
    expect(entry["workspace_id"]).toBe("ws-1");
    expect(entry["agent_id"]).toBe("agent-1");
    expect(entry["trace_id"]).toBe("trace-1");
    expect(entry["service"]).toBe("test-service");
  });
  // Spec §4.4: callers may add redaction paths but never remove the built-in ones.
  // pino's child(bindings, { redact }) replaces the parent's paths, so createLogger must stop that.
  it("a child logger given its own redact option still redacts the built-in paths", () => {
    for (const redact of [[], ["custom_field"]]) {
      const { logger, lines } = makeLogger();

      logger.child({}, { redact }).info(
        {
          password: SECRET,
          prompt: SECRET,
          req: { headers: { authorization: `Bearer ${SECRET}` } },
          custom_field: SECRET,
        },
        "msg",
      );

      const entry = parseLine(lines);
      const label = `redact=${JSON.stringify(redact)}`;
      expect(dig(entry, "password"), label).toBe(CENSOR);
      expect(dig(entry, "prompt"), label).toBe(CENSOR);
      expect(dig(entry, "req", "headers", "authorization"), label).toBe(CENSOR);
      if (redact.length > 0) {
        expect(dig(entry, "custom_field"), label).toBe(CENSOR);
      }
    }
  });

  it("a grandchild logger given its own redact option still redacts the built-in paths", () => {
    const { logger, lines } = makeLogger();

    logger.child({ a: 1 }).child({ b: 2 }, { redact: [] }).info({ password: SECRET }, "msg");

    expect(dig(parseLine(lines), "password")).toBe(CENSOR);
    expect(lines[0]).not.toContain(SECRET);
  });

  // Found in s4-sign-in step 25: each child used to inherit its parent's `child` wrapper through
  // pino's prototype chain, so every grandchild was built from the root logger. Bindings and
  // serializers added in between were lost (Fastify's per-request lines then logged the whole
  // request, query string and headers included).
  it("a grandchild keeps the bindings of every logger between it and the root", () => {
    const { logger, lines } = makeLogger();

    logger.child({ a: 1 }).child({ b: 2 }).child({ c: 3 }).info("msg");

    expect(parseLine(lines)).toMatchObject({ a: 1, b: 2, c: 3 });
  });

  it("a grandchild keeps the serializers its parent added", () => {
    const { logger, lines } = makeLogger();
    const parent = logger.child({}, { serializers: { req: () => ({ kept: true }) } });

    parent.child({ request_id: "r1" }).info({ req: { url: "/x?token=abc" } }, "msg");

    expect(parseLine(lines)).toMatchObject({ request_id: "r1", req: { kept: true } });
    expect(lines[0]).not.toContain("token=abc");
  });

  it("a grandchild of a child with serializers still redacts the built-in paths", () => {
    const { logger, lines } = makeLogger();
    const parent = logger.child({}, { serializers: { req: (value: unknown) => value } });

    parent.child({ b: 2 }).info({ password: SECRET }, "msg");

    expect(dig(parseLine(lines), "password")).toBe(CENSOR);
    expect(lines[0]).not.toContain(SECRET);
  });
});
