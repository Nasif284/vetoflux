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
      ["only the start of the secret", secret.slice(0, -1)],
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

  it("does not search for a very short password alone, which would refuse ordinary text", () => {
    const short = UpstreamCredential.basic("admin", "abc");

    expect(short.isIn({ text: "the abc of things" })).toBe(false);
    expect(short.isIn({ text: "admin:abc" })).toBe(true);
  });
});
