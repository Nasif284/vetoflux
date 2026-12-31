import { seal } from "@vetoflux/crypto";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FixedClock } from "../../../../test/fakes/services/fixed-clock.ts";
import type {
  ISessionOwner,
  IUpstreamSession,
} from "../../../application/ports/services/session-token.port.ts";
import { ProtocolVersions } from "../../../domain/enums/protocol-version.enum.ts";
import { SealedSessionToken } from "./sealed-session-token.ts";

const START = new Date("2026-12-30T10:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const OWNER: ISessionOwner = {
  workspaceId: "11111111-1111-4111-8111-111111111111",
  agentId: "22222222-2222-4222-8222-222222222222",
  upstreamId: "44444444-4444-4444-8444-444444444444",
  baseUrl: "https://mcp.example.test/mcp",
};
const ID_KEY = new Uint8Array(32).fill(5);
const SESSION: IUpstreamSession = {
  upstreamSessionId: "upstream-session-7f3a9c",
  protocolVersion: ProtocolVersions.V2025_06_18,
};

function aKey(fill = 9, length = 32): Uint8Array {
  return new Uint8Array(length).fill(fill);
}

function aSetup() {
  const clock = new FixedClock(START);
  const tokens = new SealedSessionToken({ key: aKey(), clock });
  return { clock, tokens };
}

function associatedData(owner: ISessionOwner): Uint8Array {
  const url = createHash("sha256").update(owner.baseUrl).digest("hex");
  return Buffer.from(
    `vetoflux:mcp-session:v1|${owner.workspaceId}|${owner.agentId}|${owner.upstreamId}|${url}`,
  );
}

function handSealed(payload: Uint8Array | string, owner = OWNER): string {
  const bytes = typeof payload === "string" ? Buffer.from(payload) : payload;
  const { nonce, ciphertext } = seal(aKey(), bytes, associatedData(owner));
  return Buffer.concat([nonce, ciphertext]).toString("base64url");
}

function aPayload(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    sid: "sid-1",
    ver: ProtocolVersions.V2025_06_18,
    exp: START.getTime() + DAY_MS,
    key: Buffer.from(ID_KEY).toString("base64url"),
    ...overrides,
  });
}

describe("SealedSessionToken", () => {
  it("takes a key of exactly 32 bytes and no other length", () => {
    const clock = new FixedClock(START);

    expect(() => new SealedSessionToken({ key: aKey(), clock })).not.toThrow();
    for (const length of [0, 16, 31, 33, 64]) {
      expect(() => new SealedSessionToken({ key: aKey(9, length), clock })).toThrow(Error);
    }
  });

  describe("refuses", () => {
    it("any changed character", () => {
      const { tokens } = aSetup();
      // Three lengths, so that the last character also has unused bits in some of them.
      for (const upstreamSessionId of ["a", "ab", "abc"]) {
        const token = tokens.seal({ ...SESSION, upstreamSessionId }, OWNER);
        expect(tokens.open(token, OWNER)).not.toBeNull();

        for (let index = 0; index < token.length; index += 1) {
          const other = BASE64URL.charAt(BASE64URL.indexOf(token.charAt(index)) ^ 1);
          const changed = token.slice(0, index) + other + token.slice(index + 1);

          expect(tokens.open(changed, OWNER), `position ${String(index)}`).toBeNull();
        }
      }
    });

    it("a truncated or extended token", () => {
      const { tokens } = aSetup();
      const token = tokens.seal(SESSION, OWNER);

      for (const length of [1, 16, 37, 38, token.length - 2, token.length - 1]) {
        expect(tokens.open(token.slice(0, length), OWNER)).toBeNull();
      }
      expect(tokens.open(token.slice(1), OWNER)).toBeNull();
      expect(tokens.open(`${token}A`, OWNER)).toBeNull();
      expect(tokens.open(`${token}=`, OWNER)).toBeNull();
      expect(tokens.open(`${token}\n`, OWNER)).toBeNull();
      expect(tokens.open(token, OWNER)).not.toBeNull();
    });

    it.each([
      ["empty text", ""],
      ["very long text", "A".repeat(1_000_000)],
      ["not base64url", "not a token!"],
      ["standard base64 characters", "+/+/".repeat(20)],
      ["non-ASCII text", "é".repeat(60)],
    ])("%s", (_name, text) => {
      expect(aSetup().tokens.open(text, OWNER)).toBeNull();
    });

    it.each([
      ["workspace", { workspaceId: "11111111-1111-4111-8111-999999999999" }],
      ["agent", { agentId: "22222222-2222-4222-8222-333333333333" }],
      ["upstream", { upstreamId: "44444444-4444-4444-8444-555555555555" }],
      ["base URL", { baseUrl: "https://mcp.example.test/mcp/" }],
    ])("a token of another %s", (_name, change) => {
      const { tokens } = aSetup();
      const token = tokens.seal(SESSION, OWNER);

      expect(tokens.open(token, { ...OWNER, ...change })).toBeNull();
      expect(tokens.open(token, OWNER)).toMatchObject(SESSION);
    });

    it("a token sealed with another key", () => {
      const { clock, tokens } = aSetup();
      const other = new SealedSessionToken({ key: aKey(8), clock });

      expect(tokens.open(other.seal(SESSION, OWNER), OWNER)).toBeNull();
    });

    it("a token 24 hours old or older", () => {
      const { clock, tokens } = aSetup();
      const token = tokens.seal(SESSION, OWNER);

      clock.advance(DAY_MS - 1);
      expect(tokens.open(token, OWNER)).toMatchObject(SESSION);
      clock.advance(1);
      expect(tokens.open(token, OWNER)).toBeNull();
      clock.advance(DAY_MS);
      expect(tokens.open(token, OWNER)).toBeNull();
    });

    it.each([
      ["a protocol version from before", aPayload({ ver: "2024-11-05" })],
      ["a newer protocol version", aPayload({ ver: "2026-07-28" })],
      ["no protocol version", aPayload({ ver: undefined })],
      ["no session id field", aPayload({ sid: undefined })],
      ["a number as the session id", aPayload({ sid: 5 })],
      ["no expiry", aPayload({ exp: undefined })],
      ["a text expiry", aPayload({ exp: String(START.getTime() + DAY_MS) })],
      ["a null expiry", aPayload({ exp: null })],
      ["a past expiry", aPayload({ exp: START.getTime() - 1 })],
      ["no id key, as before it was added", aPayload({ key: undefined })],
      ["a short id key", aPayload({ key: "A".repeat(42) })],
      ["a long id key", aPayload({ key: "A".repeat(44) })],
      ["a number as the id key", aPayload({ key: 5 })],
      ["an array", "[]"],
      ["JSON null", "null"],
      ["a bare string", '"sid-1"'],
      ["text that is not JSON", "{sid"],
    ])("a validly sealed payload with %s", (_name, payload) => {
      const { tokens } = aSetup();

      expect(tokens.open(handSealed(aPayload()), OWNER)).not.toBeNull();
      expect(tokens.open(handSealed(payload), OWNER)).toBeNull();
    });

    it("a validly sealed payload that is not UTF-8", () => {
      const { tokens } = aSetup();
      const [head = "", tail = ""] = aPayload({ sid: "#" }).split("#");
      const bytes = Buffer.concat([
        Buffer.from(head),
        Buffer.from([0xc3, 0x28]),
        Buffer.from(tail),
      ]);

      expect(tokens.open(handSealed(aPayload()), OWNER)).not.toBeNull();
      expect(tokens.open(handSealed(bytes), OWNER)).toBeNull();
    });
  });

  describe("round trip", () => {
    it.each(
      Object.values(ProtocolVersions).flatMap((protocolVersion) =>
        [null, "upstream-session-7f3a9c"].map((upstreamSessionId) => ({
          upstreamSessionId,
          protocolVersion,
        })),
      ),
    )("returns $upstreamSessionId with $protocolVersion", (session) => {
      const { tokens } = aSetup();

      expect(tokens.open(tokens.seal(session, OWNER), OWNER)).toMatchObject(session);
    });

    it("opens the documented token layout", () => {
      const { tokens } = aSetup();

      expect(tokens.open(handSealed(aPayload()), OWNER)).toStrictEqual({
        upstreamSessionId: "sid-1",
        protocolVersion: ProtocolVersions.V2025_06_18,
        idKey: ID_KEY,
      });
    });

    it("opens on another instance with the same key", () => {
      const { clock, tokens } = aSetup();
      const otherPod = new SealedSessionToken({ key: aKey(), clock });

      expect(otherPod.open(tokens.seal(SESSION, OWNER), OWNER)).toMatchObject(SESSION);
    });

    it("gives a base64url token that does not show the upstream session id", () => {
      const { tokens } = aSetup();
      const sid = "upstream-session-7f3a9c";

      const token = tokens.seal(SESSION, OWNER);

      expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(token).not.toContain(sid);
      expect(Buffer.from(token, "base64url").toString("latin1")).not.toContain(sid);
    });

    it("gives every session its own 32-byte id key, the same at each opening", () => {
      const { tokens } = aSetup();
      const token = tokens.seal(SESSION, OWNER);

      const first = tokens.open(token, OWNER)?.idKey;

      expect(first).toHaveLength(32);
      expect(tokens.open(token, OWNER)?.idKey).toEqual(first);
      expect(tokens.open(tokens.seal(SESSION, OWNER), OWNER)?.idKey).not.toEqual(first);
    });

    it("gives a different token on every seal", () => {
      const { tokens } = aSetup();

      expect(tokens.seal(SESSION, OWNER)).not.toBe(tokens.seal(SESSION, OWNER));
    });

    it("is not changed when the caller changes the key array afterwards", () => {
      const clock = new FixedClock(START);
      const key = aKey();
      const tokens = new SealedSessionToken({ key, clock });
      const before = tokens.seal(SESSION, OWNER);

      key.fill(0);

      expect(tokens.open(before, OWNER)).toMatchObject(SESSION);
      const fresh = new SealedSessionToken({ key: aKey(), clock });
      expect(fresh.open(tokens.seal(SESSION, OWNER), OWNER)).toMatchObject(SESSION);
    });
  });
});
