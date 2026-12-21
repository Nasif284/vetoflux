import { inspect } from "node:util";
import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { AuthTypes } from "../enums/auth-type.enum.ts";
import { UpstreamCredential } from "./upstream-credential.value-object.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRefused(fn: () => unknown, submitted: string, field: string, rule: string): void {
  const error = thrown(fn);
  expect(isDomainError(error)).toBe(true);
  if (!isDomainError(error)) return;
  expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
  expect(error.details).toEqual([{ field, rule }]);
  if (submitted !== "") {
    expect(error.message).not.toContain(submitted);
    expect(JSON.stringify(error)).not.toContain(submitted);
  }
}

describe("UpstreamCredential", () => {
  it("UpstreamCredential refuses CR, LF, NUL, non-ASCII, a leading space and over 4096 characters, and its error never contains the value", () => {
    const cases: [string, string][] = [
      ["tok\ren-value-1", ErrorRules.PRINTABLE_ASCII],
      ["tok\nen-value-2", ErrorRules.PRINTABLE_ASCII],
      ["tok\u0000en-value-3", ErrorRules.PRINTABLE_ASCII],
      ["tokén-value-4", ErrorRules.PRINTABLE_ASCII],
      [" leading-space-5", ErrorRules.NOT_ALLOWED],
      ["z".repeat(4097), ErrorRules.LENGTH],
    ];
    for (const [value, rule] of cases) {
      expectRefused(() => UpstreamCredential.bearer(value), value, "credential.secret", rule);
      expectRefused(() => UpstreamCredential.header(value), value, "credential.secret", rule);
      expectRefused(
        () => UpstreamCredential.basic("alice", value),
        value,
        "credential.password",
        rule,
      );
    }
  });

  it.each([
    ["a tab", "ab\tcd", ErrorRules.PRINTABLE_ASCII],
    ["a delete character", "ab\u007fcd", ErrorRules.PRINTABLE_ASCII],
    ["a trailing space", "trailing-space ", ErrorRules.NOT_ALLOWED],
  ])("UpstreamCredential refuses a secret with %s", (_label, value, rule) => {
    expectRefused(() => UpstreamCredential.bearer(value), value, "credential.secret", rule);
  });

  it("UpstreamCredential refuses an empty secret, password and username", () => {
    expectRefused(() => UpstreamCredential.bearer(""), "", "credential.secret", ErrorRules.LENGTH);
    expectRefused(() => UpstreamCredential.header(""), "", "credential.secret", ErrorRules.LENGTH);
    expectRefused(
      () => UpstreamCredential.basic("alice", ""),
      "",
      "credential.password",
      ErrorRules.LENGTH,
    );
    expectRefused(
      () => UpstreamCredential.basic("", "pw"),
      "",
      "credential.username",
      ErrorRules.LENGTH,
    );
  });

  it("UpstreamCredential accepts 4096 characters and refuses a username over 256", () => {
    const longest = "a".repeat(4096);
    expect(UpstreamCredential.bearer(longest).secret?.reveal()).toBe(longest);
    const tooLong = "u".repeat(257);
    expectRefused(
      () => UpstreamCredential.basic(tooLong, "pw"),
      tooLong,
      "credential.username",
      ErrorRules.LENGTH,
    );
    expect(UpstreamCredential.basic("u".repeat(256), "pw").username?.reveal()).toBe(
      "u".repeat(256),
    );
  });

  it("a basic credential refuses a username with a colon", () => {
    expectRefused(
      () => UpstreamCredential.basic("ali:ce", "password-value"),
      "ali:ce",
      "credential.username",
      ErrorRules.NOT_ALLOWED,
    );
  });

  it("UpstreamCredential applies the character rules to the username too", () => {
    expectRefused(
      () => UpstreamCredential.basic("al\nice", "pw"),
      "al\nice",
      "credential.username",
      ErrorRules.PRINTABLE_ASCII,
    );
    expectRefused(
      () => UpstreamCredential.basic(" alice", "pw"),
      " alice",
      "credential.username",
      ErrorRules.NOT_ALLOWED,
    );
  });

  it("the credential hint is empty below 16 characters and the last 4 otherwise", () => {
    expect(UpstreamCredential.bearer("a".repeat(15)).hint()).toBe("");
    expect(UpstreamCredential.bearer(`${"a".repeat(12)}wxyz`).hint()).toBe("wxyz");
    expect(UpstreamCredential.header("short").hint()).toBe("");
    expect(UpstreamCredential.header("0123456789abcdef").hint()).toBe("cdef");
    expect(UpstreamCredential.basic("alice", "p".repeat(15)).hint()).toBe("");
    expect(
      UpstreamCredential.basic("a-very-long-username-here", `${"p".repeat(12)}1234`).hint(),
    ).toBe("1234");
  });

  it("UpstreamCredential reports its auth type", () => {
    expect(UpstreamCredential.bearer("s").authType).toBe(AuthTypes.BEARER);
    expect(UpstreamCredential.header("s").authType).toBe(AuthTypes.CUSTOM_HEADER);
    expect(UpstreamCredential.basic("u", "p").authType).toBe(AuthTypes.BASIC);
  });

  it("UpstreamCredential exposes the fields that belong to its kind", () => {
    const bearer = UpstreamCredential.bearer("the-value");
    expect(bearer.secret?.reveal()).toBe("the-value");
    expect(bearer.username).toBeNull();
    expect(bearer.password).toBeNull();
    const basic = UpstreamCredential.basic("alice", "pw");
    expect(basic.secret).toBeNull();
    expect(basic.username?.reveal()).toBe("alice");
    expect(basic.password?.reveal()).toBe("pw");
  });

  it("UpstreamCredential toPlaintext is the JSON the sealer stores", () => {
    const bearer = UpstreamCredential.bearer("tok-1").toPlaintext().reveal();
    const header = UpstreamCredential.header("tok-2").toPlaintext().reveal();
    const basic = UpstreamCredential.basic("alice", "pw-3").toPlaintext().reveal();
    expect(JSON.parse(bearer)).toEqual({ secret: "tok-1" });
    expect(JSON.parse(header)).toEqual({ secret: "tok-2" });
    expect(JSON.parse(basic)).toEqual({ username: "alice", password: "pw-3" });
  });

  it("UpstreamCredential never shows a value through toString, JSON, inspect or its plaintext", () => {
    const credentials = [
      UpstreamCredential.bearer("hidden-bearer-value"),
      UpstreamCredential.basic("hidden-username", "hidden-password-value"),
    ];
    for (const credential of credentials) {
      const shown = [
        String(credential),
        JSON.stringify(credential),
        inspect(credential, { depth: 5, showHidden: true }),
        String(credential.toPlaintext()),
        JSON.stringify(credential.toPlaintext()),
        inspect(credential.toPlaintext()),
      ].join("|");
      expect(shown).not.toContain("hidden-");
    }
  });
});
