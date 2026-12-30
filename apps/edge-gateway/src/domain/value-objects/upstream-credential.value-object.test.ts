import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { UpstreamCredential } from "./upstream-credential.value-object.ts";

const SECRET = "s3cr3t-value";
const PAIR = Buffer.from("jürgen:pässword", "utf8").toString("base64");

const CREDENTIALS = [
  ["bearer", () => UpstreamCredential.bearer(SECRET), SECRET],
  ["custom header", () => UpstreamCredential.customHeader("X-API-Key", SECRET), SECRET],
  ["basic", () => UpstreamCredential.basic("jürgen", "pässword"), PAIR],
] as const;

function deeplyNested(leaf: unknown): unknown {
  let value = leaf;
  for (let depth = 0; depth < 200_000; depth += 1) {
    value = [value];
  }
  return value;
}

describe("UpstreamCredential", () => {
  it.each(CREDENTIALS)("never prints a %s credential", (_kind, build, secret) => {
    const credential = build();
    const printed = [
      String(credential),
      JSON.stringify({ credential }),
      inspect(credential, { showHidden: true, depth: 5 }),
      inspect({ nested: [credential] }),
    ];
    for (const text of printed) {
      expect(text).toContain("[redacted]");
      expect(text).not.toContain(secret);
      expect(text).not.toContain("pässword");
    }
  });

  it("builds the bearer header", () => {
    expect(UpstreamCredential.bearer("x").revealHeader()).toEqual({ authorization: "Bearer x" });
  });

  it("builds a custom header with a lower-case name", () => {
    expect(UpstreamCredential.customHeader("X-API-Key", "x").revealHeader()).toEqual({
      "x-api-key": "x",
    });
  });

  it("builds the basic header from the UTF-8 bytes of user and password", () => {
    expect(UpstreamCredential.basic("jürgen", "pässword").revealHeader()).toEqual({
      authorization: `Basic ${PAIR}`,
    });
  });

  describe.each(CREDENTIALS)("isIn for %s", (_kind, build, secret) => {
    it.each([
      ["a string", secret],
      ["part of a longer string", `before ${secret} after`],
      ["a value in an object", { content: [{ text: secret }] }],
      ["an object key", { a: { [`x-${secret}`]: 1 } }],
      ["a nested array", [[1, [null, secret]]]],
      ["a __proto__ key from parsed JSON", JSON.parse(`{"__proto__":"${secret}"}`) as unknown],
    ])("finds the secret as %s", (_case, value) => {
      expect(build().isIn(value)).toBe(true);
    });

    it.each([
      ["null", null],
      ["a number", 42],
      ["a boolean", true],
      ["an empty object", {}],
      ["other text", { content: [{ text: "nothing here" }] }],
      ["only the start of the secret", secret.slice(0, -2)],
    ])("finds nothing in %s", (_case, value) => {
      expect(build().isIn(value)).toBe(false);
    });
  });

  it("finds the secret at the bottom of a very deep value without crashing", () => {
    expect(UpstreamCredential.bearer(SECRET).isIn(deeplyNested(SECRET))).toBe(true);
  });

  it("answers false for a very deep value without the secret", () => {
    expect(UpstreamCredential.bearer(SECRET).isIn(deeplyNested("other"))).toBe(false);
  });
});

describe("UpstreamCredential finds other forms of the secret", () => {
  const base64 = (text: string) => Buffer.from(text, "utf8").toString("base64");
  const TOKEN = "made-up-token-0001";
  const bearer = UpstreamCredential.bearer(TOKEN);
  const custom = UpstreamCredential.customHeader("x-api-key", TOKEN);
  const basic = UpstreamCredential.basic("jürgen", "pässword");

  it.each([
    ["the base64 form of a bearer token", bearer, base64(TOKEN)],
    ["the base64 form of a custom header", custom, base64(TOKEN)],
    ["the password of basic auth", basic, "pässword"],
    ["user and password of basic auth", basic, "jürgen:pässword"],
    ["the base64 form of the password", basic, base64("pässword")],
  ])("%s", (_name, credential, text) => {
    expect(credential.isIn({ content: [{ text: `before ${text} after` }] })).toBe(true);
  });

  it.each(["made-up-token-001", "made-up-token-0001", "made-up-token-00001", "???>>>~~~ÿÿ-0001"])(
    "every base64 form of %s, with and without padding",
    (token) => {
      const credential = UpstreamCredential.bearer(token);
      const padded = base64(token);
      const urlSafe = Buffer.from(token, "utf8").toString("base64url");

      for (const form of [padded, padded.replace(/=+$/, ""), urlSafe]) {
        expect(credential.isIn({ text: `before ${form} after` })).toBe(true);
      }
    },
  );

  it.each(["x-oauth-basic", "api_token", "X-OAuth-Basic"])(
    "a username that is the API key, because its password is the placeholder %s",
    (placeholder) => {
      const apiKeyAsUser = UpstreamCredential.basic("made-up-api-key-0001", placeholder);

      expect(apiKeyAsUser.isIn({ text: "key made-up-api-key-0001" })).toBe(true);
      expect(apiKeyAsUser.isIn({ text: `use ${placeholder} as the password` })).toBe(false);
    },
  );

  it("a very long token by its end", () => {
    const token = Array.from({ length: 500 }, (_, index) => `part-${String(index)}`).join(".");
    const credential = UpstreamCredential.bearer(token);

    for (const form of [token, base64(token), Buffer.from(token).toString("base64url")]) {
      expect(credential.isIn({ text: `before ${form} after` })).toBe(true);
    }
    expect(credential.isIn({ text: token.slice(0, -8) })).toBe(false);
  });

  it.each([
    ["starts with its only different character", `b${"a".repeat(4_095)}`],
    ["has it 64 characters before the end", `${"a".repeat(4_032)}b${"a".repeat(63)}`],
  ])("searches a similar answer within a second when a repetitive token %s", (_n, token) => {
    const nearMisses = [token, token.slice(-64)].map((text) => `${text.slice(0, -1)}#`.repeat(12));
    const text = nearMisses.join("") + "a".repeat(1024 * 1024);
    const startedAt = performance.now();

    UpstreamCredential.bearer(token).isIn({ text });

    expect(performance.now() - startedAt).toBeLessThan(1_000);
  });

  it("a long username whose password is too short to be the secret", () => {
    const apiKeyAsUser = UpstreamCredential.basic("made-up-api-key-0001", "x");

    expect(apiKeyAsUser.isIn({ text: "key made-up-api-key-0001" })).toBe(true);
  });

  it("does not search for the username when the password is long enough to be the secret", () => {
    const person = UpstreamCredential.basic("someone@example.test", "pässword");

    expect(person.isIn({ text: "owner: someone@example.test" })).toBe(false);
  });

  it("does not search for a very short password alone, which would refuse ordinary text", () => {
    const short = UpstreamCredential.basic("admin", "abc");

    expect(short.isIn({ text: "the abc of things" })).toBe(false);
    expect(short.isIn({ text: "admin:abc" })).toBe(true);
  });
});
