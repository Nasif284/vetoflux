import { createLogger } from "@vetoflux/logger";
import { describe, expect, it } from "vitest";
import { PinoNestLogger } from "./pino-nest-logger.ts";
import { S4_REDACT_PATHS } from "./redact-paths.ts";

type LogLine = Record<string, unknown>;

function setup(): { nestLogger: PinoNestLogger; lines: LogLine[]; raw: string[] } {
  const lines: LogLine[] = [];
  const raw: string[] = [];
  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    extraRedactPaths: S4_REDACT_PATHS,
    destination: {
      write(line: string): void {
        raw.push(line);
        lines.push(JSON.parse(line) as LogLine);
      },
    },
  });
  return { nestLogger: new PinoNestLogger(logger), lines, raw };
}

function firstLine(lines: LogLine[]): LogLine {
  const line = lines[0];
  if (line === undefined) {
    throw new Error("no log line was written");
  }
  return line;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    throw new Error("expected an object");
  }
  return Object.fromEntries(Object.entries(value));
}

describe("PinoNestLogger", () => {
  it("a Nest message object with a password or token is redacted", () => {
    const { nestLogger, lines, raw } = setup();

    nestLogger.log({ password: "hunter2", token: "tok-123" }, "Ctx");

    const line = firstLine(lines);
    expect(line["password"]).toBe("[redacted]");
    expect(line["token"]).toBe("[redacted]");
    expect(line["context"]).toBe("Ctx");
    const serialized = raw.join("");
    expect(serialized).not.toContain("hunter2");
    expect(serialized).not.toContain("tok-123");
  });

  it("a Nest message object with an S4 token field is redacted", () => {
    const { nestLogger, lines } = setup();

    nestLogger.warn({ refresh_token: "rt-secret", nested: { access_token: "at-secret" } });

    const line = firstLine(lines);
    expect(line["refresh_token"]).toBe("[redacted]");
    expect(asRecord(line["nested"])["access_token"]).toBe("[redacted]");
  });

  it("an Error message is logged under err with its stack and context", () => {
    const { nestLogger, lines } = setup();

    nestLogger.error(new Error("boom"), "ExceptionsHandler");

    const line = firstLine(lines);
    const err = asRecord(line["err"]);
    expect(line["level"]).toBe(50);
    expect(err["message"]).toBe("boom");
    expect(err["stack"]).toBeDefined();
    expect(line["context"]).toBe("ExceptionsHandler");
  });

  it("error with a stack string and context writes both fields", () => {
    const { nestLogger, lines } = setup();

    nestLogger.error("failed", "STACK-TEXT", "Ctx");

    const line = firstLine(lines);
    expect(line["msg"]).toBe("failed");
    expect(line["stack"]).toBe("STACK-TEXT");
    expect(line["context"]).toBe("Ctx");
  });

  it("error with only a stack-shaped string writes it as the stack, not the context", () => {
    const { nestLogger, lines } = setup();

    nestLogger.error("failed", "Error: failed\n    at handler (app.ts:1:1)");

    const line = firstLine(lines);
    expect(line["stack"]).toBe("Error: failed\n    at handler (app.ts:1:1)");
    expect("context" in line).toBe(false);
  });

  it.each([
    ["log", 30],
    ["error", 50],
    ["warn", 40],
    ["debug", 20],
    ["verbose", 10],
    ["fatal", 60],
  ] as const)("maps each Nest method to the pino level: %s", (method, level) => {
    const { nestLogger, lines } = setup();

    nestLogger[method]("hello", "Ctx");

    const line = firstLine(lines);
    expect(line["level"]).toBe(level);
    expect(line["msg"]).toBe("hello");
    expect(line["context"]).toBe("Ctx");
  });

  it("a string message without context has no context field", () => {
    const { nestLogger, lines } = setup();

    nestLogger.log("hello");

    const line = firstLine(lines);
    expect(line["msg"]).toBe("hello");
    expect("context" in line).toBe(false);
  });
});
