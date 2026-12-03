import { describe, it, expect } from "vitest";
import { loadConfig, field, Secret, ConfigError } from "./index.ts";

type Env = Record<string, string | undefined>;

const LEAK = "leaky-value-123";

// A schema that uses every field type. Only fields without a default are required.
const schema = {
  HOST: field.string(),
  PORT: field.int({ min: 1, max: 65535 }),
  DEBUG: field.bool({ default: false }),
  MODE: field.enum({ values: ["dev", "prod"] as const }),
  DB_URL: field.url({ protocols: ["postgres:", "postgresql:"] }),
  API_KEY: field.secret(),
};

const validEnv: Env = {
  HOST: "localhost",
  PORT: "8080",
  DEBUG: "true",
  MODE: "prod",
  DB_URL: "postgres://db.internal:5432/vetoflux",
  API_KEY: "sk-raw-key",
};

// Runs loadConfig and returns the ConfigError it throws. Fails the test if nothing is thrown.
function loadAndCatch(env: Env): ConfigError {
  try {
    loadConfig(schema, env);
  } catch (err) {
    if (err instanceof ConfigError) {
      return err;
    }
    throw err;
  }
  throw new Error("expected loadConfig to throw ConfigError");
}

function variablesWithProblems(err: ConfigError): string[] {
  return err.problems.map((problem) => problem.variable).sort();
}

describe("loadConfig", () => {
  it("throws ConfigError when a required variable is missing", () => {
    const env: Env = { ...validEnv, HOST: undefined };

    expect(() => loadConfig(schema, env)).toThrow(ConfigError);
    const err = loadAndCatch(env);
    expect(variablesWithProblems(err)).toStrictEqual(["HOST"]);
    expect(err.message).toContain("HOST");
  });

  it("treats an empty string as missing", () => {
    // HOST and PORT are required, so empty is an error.
    const err = loadAndCatch({ ...validEnv, HOST: "", PORT: "" });
    expect(variablesWithProblems(err)).toStrictEqual(["HOST", "PORT"]);

    // DEBUG has a default, so empty falls back to the default.
    const cfg = loadConfig(schema, { ...validEnv, DEBUG: "" });
    expect(cfg.DEBUG).toBe(false);
  });

  it("reports every invalid variable, not only the first", () => {
    const err = loadAndCatch({
      HOST: undefined,
      PORT: "abc",
      DEBUG: "maybe",
      MODE: "staging",
      DB_URL: "http://example.com",
      API_KEY: "",
    });

    expect(variablesWithProblems(err)).toStrictEqual(Object.keys(schema).sort());
    for (const name of Object.keys(schema)) {
      expect(err.message).toContain(name);
    }
  });

  it("never includes a variable's value in the error message or stack", () => {
    const err = loadAndCatch({
      HOST: LEAK,
      PORT: LEAK,
      DEBUG: LEAK,
      MODE: LEAK,
      DB_URL: `not a url ${LEAK}`,
      API_KEY: "",
    });

    expect(err.problems.length).toBeGreaterThan(0);
    expect(err.message).not.toContain(LEAK);
    expect(err.stack).not.toContain(LEAK);
    expect(JSON.stringify(err.problems)).not.toContain(LEAK);

    // A well-formed URL with the wrong protocol must not leak either.
    const protocolErr = loadAndCatch({ ...validEnv, DB_URL: `http://${LEAK}.example.com` });
    expect(variablesWithProblems(protocolErr)).toStrictEqual(["DB_URL"]);
    expect(protocolErr.message).not.toContain(LEAK);
    expect(protocolErr.stack).not.toContain(LEAK);
    expect(JSON.stringify(protocolErr.problems)).not.toContain(LEAK);
  });

  it('rejects an int field with trailing text ("12abc"), a float ("1.5"), exponent ("1e3") or out-of-range value', () => {
    const badPorts = ["12abc", "1.5", "1e3", " 12", "0", "65536", "-1"];
    for (const port of badPorts) {
      const err = loadAndCatch({ ...validEnv, PORT: port });
      expect(variablesWithProblems(err), `PORT=${port}`).toStrictEqual(["PORT"]);
    }

    // Sanity check: a plain integer in range is still accepted.
    expect(loadConfig(schema, { ...validEnv, PORT: "1" }).PORT).toBe(1);
  });

  it('rejects a bool field that is not exactly "true" or "false" ("yes", "1", "TRUE")', () => {
    for (const value of ["yes", "1", "TRUE", "True", "false "]) {
      const err = loadAndCatch({ ...validEnv, DEBUG: value });
      expect(variablesWithProblems(err), `DEBUG=${value}`).toStrictEqual(["DEBUG"]);
    }

    expect(loadConfig(schema, { ...validEnv, DEBUG: "false" }).DEBUG).toBe(false);
  });

  it("rejects an enum field with a value outside the list", () => {
    for (const value of ["staging", "PROD", "dev,prod"]) {
      const err = loadAndCatch({ ...validEnv, MODE: value });
      expect(variablesWithProblems(err), `MODE=${value}`).toStrictEqual(["MODE"]);
    }
  });

  it("rejects a url field with a disallowed protocol or an unparsable value", () => {
    const badUrls = ["http://example.com", "mysql://db.internal/app", `not a url ${LEAK}`];
    for (const url of badUrls) {
      const err = loadAndCatch({ ...validEnv, DB_URL: url });
      expect(variablesWithProblems(err), `DB_URL=${url}`).toStrictEqual(["DB_URL"]);
      expect(err.message).not.toContain(LEAK);
    }

    // Both listed protocols are accepted.
    const accepted = loadConfig(schema, { ...validEnv, DB_URL: "postgresql://db.internal/app" });
    expect(accepted.DB_URL).toBe("postgresql://db.internal/app");
  });

  // A URL field comes back as a plain string, so a password inside it would reach any log of
  // the config. Credentials belong in a field.secret().
  it("rejects a url field that carries a username or password, without echoing it", () => {
    const withCredentials = [
      `postgres://admin:${LEAK}@db.internal/app`,
      `postgres://${LEAK}@db.internal/app`,
      `postgres://:${LEAK}@db.internal/app`,
    ];
    for (const url of withCredentials) {
      const err = loadAndCatch({ ...validEnv, DB_URL: url });
      expect(variablesWithProblems(err), `DB_URL=${url}`).toStrictEqual(["DB_URL"]);
      expect(err.message).not.toContain(LEAK);
    }
  });

  it("has no default for a secret field even if the schema tries to set one", () => {
    // @ts-expect-error -- secrets never have defaults; this checks the runtime guard
    expect(() => field.secret({ default: "x" })).toThrow(ConfigError);
  });

  it("does not copy variables that are not in the schema", () => {
    const cfg = loadConfig(schema, {
      ...validEnv,
      PATH: "/usr/bin",
      OTHER_SECRET: LEAK,
    });

    expect(Object.keys(cfg).sort()).toStrictEqual(Object.keys(schema).sort());
  });

  it("returns a deep-frozen object; mutation throws", () => {
    const cfg = loadConfig(schema, validEnv);
    expect(Object.isFrozen(cfg)).toBe(true);

    // ES modules are strict mode, so writing to a frozen object throws TypeError.
    const target: Record<string, unknown> = cfg;
    expect(() => {
      target["PORT"] = 1;
    }).toThrow(TypeError);
    expect(() => {
      target["API_KEY"] = new Secret("attacker-key");
    }).toThrow(TypeError);
    expect(() => {
      target["EXTRA"] = "new";
    }).toThrow(TypeError);

    // The values are unchanged and the secret is still the original one.
    expect(cfg.PORT).toBe(8080);
    expect(cfg.API_KEY.reveal()).toBe("sk-raw-key");
  });

  it("returns typed values when every variable is valid", () => {
    const cfg = loadConfig(schema, validEnv);

    expect(cfg.HOST).toBe("localhost");
    expect(cfg.PORT).toBe(8080);
    expect(typeof cfg.PORT).toBe("number");
    expect(cfg.DEBUG).toBe(true);
    expect(typeof cfg.DEBUG).toBe("boolean");
    expect(cfg.MODE).toBe("prod");
    expect(cfg.DB_URL).toBe("postgres://db.internal:5432/vetoflux");
    expect(cfg.API_KEY).toBeInstanceOf(Secret);
    expect(cfg.API_KEY.reveal()).toBe("sk-raw-key");
  });

  it("applies defaults when an optional variable is missing", () => {
    const withDefaults = {
      HOST: field.string({ default: "0.0.0.0" }),
      PORT: field.int({ min: 1, max: 65535, default: 3000 }),
      DEBUG: field.bool({ default: false }),
      MODE: field.enum({ values: ["dev", "prod"] as const, default: "dev" }),
    };
    const cfg = loadConfig(withDefaults, {});

    expect(cfg).toStrictEqual({ HOST: "0.0.0.0", PORT: 3000, DEBUG: false, MODE: "dev" });
  });
});
