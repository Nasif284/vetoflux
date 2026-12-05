import { ConfigError, type ConfigProblem } from "./config-error.ts";
import type { Field, FieldValue } from "./fields.ts";
import { Secret } from "./secret.ts";

export type Env = Readonly<Record<string, string | undefined>>;
export type Schema = Readonly<Record<string, Field>>;
export type Config<S extends Schema> = { readonly [Name in keyof S]: FieldValue<S[Name]> };

type ParseResult = { ok: true; value: unknown } | { ok: false; rule: string };

// Only an optional minus sign and digits: rejects "12abc", "1.5", "1e3", " 12" and "0x10",
// which Number() or parseInt() would quietly accept or truncate.
const WHOLE_NUMBER = /^-?\d+$/;

/**
 * Reads every variable in `schema` from `env` and checks it. Fails closed: if any variable
 * is missing or invalid, it throws one ConfigError listing all of them, and the service
 * must not start. Variables not in the schema are not copied.
 *
 * `env` is a parameter (main passes process.env) so no code reads the environment on its own.
 */
export function loadConfig<S extends Schema>(schema: S, env: Env): Config<S> {
  const values: Record<string, unknown> = {};
  const problems: ConfigProblem[] = [];

  for (const [name, spec] of Object.entries(schema)) {
    // Object.hasOwn: ignore inherited keys such as "toString" on the env object.
    const raw = Object.hasOwn(env, name) ? env[name] : undefined;
    const result = readField(spec, raw);
    if (result.ok) {
      values[name] = result.value;
    } else {
      problems.push({ variable: name, rule: result.rule });
    }
  }

  if (problems.length > 0) {
    throw new ConfigError(problems);
  }
  // Every value is a primitive or a frozen Secret, so freezing the top level is a deep freeze.
  return Object.freeze(values) as Config<S>;
}

function readField(spec: Field, raw: string | undefined): ParseResult {
  // An empty string counts as missing: `PORT=` in a .env file means "not set".
  if (raw === undefined || raw === "") {
    if (spec.kind !== "secret" && spec.default !== undefined) {
      return { ok: true, value: spec.default };
    }
    return { ok: false, rule: "is required" };
  }

  // Rules below describe what was expected and never repeat `raw`, which may be a secret.
  switch (spec.kind) {
    case "string":
      return { ok: true, value: raw };
    case "secret":
      return { ok: true, value: new Secret(raw) };
    case "int":
      return readInt(spec.min, spec.max, raw);
    case "bool":
      return readBool(raw);
    case "enum":
      return spec.values.includes(raw)
        ? { ok: true, value: raw }
        : { ok: false, rule: `must be one of: ${spec.values.join(", ")}` };
    case "url":
      return readUrl(spec.protocols, raw);
  }
}

function readInt(min: number | undefined, max: number | undefined, raw: string): ParseResult {
  if (!WHOLE_NUMBER.test(raw)) {
    return { ok: false, rule: "must be a whole number" };
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    return { ok: false, rule: "must be a whole number in the safe integer range" };
  }
  if (min !== undefined && value < min) {
    return { ok: false, rule: `must be at least ${String(min)}` };
  }
  if (max !== undefined && value > max) {
    return { ok: false, rule: `must be at most ${String(max)}` };
  }
  return { ok: true, value };
}

function readBool(raw: string): ParseResult {
  // Exactly "true" or "false": a typo such as "ture" or "False" must not silently mean false.
  if (raw === "true") return { ok: true, value: true };
  if (raw === "false") return { ok: true, value: false };
  return { ok: false, rule: 'must be "true" or "false"' };
}

function readUrl(protocols: readonly string[], raw: string): ParseResult {
  // URL.canParse instead of try/new URL: the TypeError from new URL repeats the input,
  // and the input could hold a password (postgres://user:pass@host).
  if (!URL.canParse(raw)) {
    return { ok: false, rule: "must be a valid URL" };
  }
  const url = new URL(raw);
  if (!protocols.includes(url.protocol)) {
    return { ok: false, rule: `must use one of these protocols: ${protocols.join(", ")}` };
  }
  // A url field is returned as a plain string, so a password inside it would leak wherever
  // the config is logged. Credentials go in their own field.secret() instead.
  if (url.username !== "" || url.password !== "") {
    return { ok: false, rule: "must not contain a username or password (use a secret field)" };
  }
  return { ok: true, value: raw };
}
