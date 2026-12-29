import { ConfigError, type IConfigProblem } from "./config-error.ts";
import type { Field, FieldValue } from "./fields.ts";
import { Secret } from "./secret.ts";

export type Env = Readonly<Record<string, string | undefined>>;
export type Schema = Readonly<Record<string, Field>>;
export type Config<S extends Schema> = { readonly [Name in keyof S]: FieldValue<S[Name]> };

type ParseResult = { ok: true; value: unknown } | { ok: false; rule: string };

// Only "-" and digits: Number() and parseInt() accept "12abc", "1e3", " 12" and "0x10".
const WHOLE_NUMBER = /^-?\d+$/;

export function loadConfig<S extends Schema>(schema: S, env: Env): Config<S> {
  const values: Record<string, unknown> = {};
  const problems: IConfigProblem[] = [];

  for (const [name, spec] of Object.entries(schema)) {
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
  return Object.freeze(values) as Config<S>;
}

function readField(spec: Field, raw: string | undefined): ParseResult {
  if (raw === undefined || raw === "") {
    if (spec.kind !== "secret" && spec.default !== undefined) {
      return { ok: true, value: spec.default };
    }
    return { ok: false, rule: "is required" };
  }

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
  if (raw === "true") return { ok: true, value: true };
  if (raw === "false") return { ok: true, value: false };
  return { ok: false, rule: 'must be "true" or "false"' };
}

function readUrl(protocols: readonly string[], raw: string): ParseResult {
  // Security: URL.canParse, because new URL's TypeError repeats the input, password included.
  if (!URL.canParse(raw)) {
    return { ok: false, rule: "must be a valid URL" };
  }
  const url = new URL(raw);
  if (!protocols.includes(url.protocol)) {
    return { ok: false, rule: `must use one of these protocols: ${protocols.join(", ")}` };
  }
  if (url.username !== "" || url.password !== "") {
    return { ok: false, rule: "must not contain a username or password (use a secret field)" };
  }
  return { ok: true, value: raw };
}
