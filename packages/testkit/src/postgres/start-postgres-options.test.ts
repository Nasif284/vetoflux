import { describe, expect, it } from "vitest";
import {
  DEFAULT_STARTUP_TIMEOUT_MS,
  validateStartPostgresOptions,
  type LoginSpec,
  type StartPostgresOptions,
} from "./start-postgres-options.ts";

const INJECTION = 's4_app"; DROP ROLE x; --';
const LONG_NAME = `a${"b".repeat(63)}`; // 64 characters, one too many

const validOptions: StartPostgresOptions = {
  database: "vf_control",
  logins: [
    { name: "s4_migrator", kind: "migrator" },
    { name: "s4_app", kind: "app" },
    { name: "s4_app_bypass", kind: "app", bypassRls: true },
  ],
  migrate: { as: "s4_migrator", run: () => Promise.resolve() },
};

function withLogins(logins: readonly LoginSpec[]): StartPostgresOptions {
  return { ...validOptions, logins };
}

function errorMessageOf(options: StartPostgresOptions): string {
  let thrown: unknown;
  try {
    validateStartPostgresOptions(options);
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(Error);
  return thrown instanceof Error ? thrown.message : "";
}

const badNames = [
  INJECTION,
  "S4_App",
  "",
  "1abc",
  LONG_NAME,
  "has-dash",
  "has space",
  "vf-control",
  "VF_CONTROL",
];

describe("validateStartPostgresOptions: unhappy paths", () => {
  it.each(badNames)("rejects the login name %j and does not echo it", (badName) => {
    const message = errorMessageOf(
      withLogins([
        { name: badName, kind: "app" },
        { name: "s4_migrator", kind: "migrator" },
      ]),
    );

    expect(message).toContain("logins[0]");
    if (badName !== "") {
      // A bad name may be an injection attempt, so it must never be copied into the message.
      expect(message).not.toContain(badName);
    }
  });

  it.each(["postgres", "pg_anything", "pg_monitor"])(
    "rejects the reserved login name %s",
    (name) => {
      expect(
        errorMessageOf(
          withLogins([
            { name, kind: "app" },
            { name: "s4_migrator", kind: "migrator" },
          ]),
        ),
      ).toContain("logins[0]");
    },
  );

  it("rejects duplicate login names and names the duplicate", () => {
    const message = errorMessageOf(
      withLogins([
        { name: "s4_migrator", kind: "migrator" },
        { name: "s4_app", kind: "app" },
        { name: "s4_app", kind: "app" },
      ]),
    );

    expect(message).toContain("s4_app");
    expect(message.toLowerCase()).toContain("duplicate");
  });

  it("rejects bypassRls on a migrator login", () => {
    const message = errorMessageOf(
      withLogins([{ name: "s4_migrator", kind: "migrator", bypassRls: true }]),
    );

    expect(message).toContain("bypassRls");
    expect(message).toContain("s4_migrator");
  });

  it("rejects migrate.as naming an undeclared login", () => {
    const message = errorMessageOf({
      ...validOptions,
      migrate: { as: "ghost", run: () => Promise.resolve() },
    });

    expect(message).toContain("migrate.as");
  });

  it("rejects migrate.as naming an app login", () => {
    const message = errorMessageOf({
      ...validOptions,
      migrate: { as: "s4_app", run: () => Promise.resolve() },
    });

    expect(message).toContain("migrate.as");
  });

  it.each(badNames)("rejects the database name %j and does not echo it", (badName) => {
    const message = errorMessageOf({ ...validOptions, database: badName });

    expect(message).toContain("database");
    if (badName !== "") {
      expect(message).not.toContain(badName);
    }
  });

  it.each([9_999, 600_001, 1.5, Number.NaN])("rejects startupTimeoutMs %s", (startupTimeoutMs) => {
    expect(errorMessageOf({ ...validOptions, startupTimeoutMs })).toContain("startupTimeoutMs");
  });

  it("reports every problem in one Error, one per line", () => {
    const message = errorMessageOf({
      database: "VF_CONTROL",
      logins: [
        { name: "s4_migrator", kind: "migrator", bypassRls: true },
        { name: "postgres", kind: "app" },
      ],
      migrate: { as: "ghost", run: () => Promise.resolve() },
      startupTimeoutMs: 5,
    });

    expect(message).toContain("database");
    expect(message).toContain("logins[1]");
    expect(message).toContain("bypassRls");
    expect(message).toContain("migrate.as");
    expect(message).toContain("startupTimeoutMs");
    const lines = message.split("\n").filter((line) => line.trim() !== "");
    expect(lines.length).toBeGreaterThanOrEqual(5);
  });
});

describe("validateStartPostgresOptions: happy paths", () => {
  it("accepts a fully valid options object", () => {
    expect(() => {
      validateStartPostgresOptions(validOptions);
    }).not.toThrow();
  });

  it("accepts options without migrate", () => {
    expect(() => {
      validateStartPostgresOptions({
        database: "vf_control",
        logins: [{ name: "s4_app", kind: "app" }],
      });
    }).not.toThrow();
  });

  it.each([10_000, 600_000])("accepts startupTimeoutMs %s", (startupTimeoutMs) => {
    expect(() => {
      validateStartPostgresOptions({ ...validOptions, startupTimeoutMs });
    }).not.toThrow();
  });

  it("accepts a 63-character name", () => {
    expect(() => {
      validateStartPostgresOptions({ ...validOptions, database: LONG_NAME.slice(1) });
    }).not.toThrow();
  });
});

describe("DEFAULT_STARTUP_TIMEOUT_MS", () => {
  it("is 120 seconds", () => {
    expect(DEFAULT_STARTUP_TIMEOUT_MS).toBe(120_000);
  });
});
