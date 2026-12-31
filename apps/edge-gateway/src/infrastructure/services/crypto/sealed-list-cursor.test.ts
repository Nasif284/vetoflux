import { describe, expect, it } from "vitest";
import { FixedClock } from "../../../../test/fakes/services/fixed-clock.ts";
import type { IMcpSession } from "../../../application/ports/services/session-token.port.ts";
import { ProtocolVersions } from "../../../domain/enums/protocol-version.enum.ts";
import { SealedListCursor } from "./sealed-list-cursor.ts";
import { SealedSessionToken } from "./sealed-session-token.ts";

const KEY = new Uint8Array(32).fill(9);
const OWNER = {
  workspaceId: "workspace-1",
  agentId: "agent-1",
  upstreamId: "upstream-1",
  baseUrl: "https://mcp.example.test/mcp",
};
const SESSION: IMcpSession = {
  upstreamSessionId: "u-1",
  protocolVersion: ProtocolVersions.V2025_06_18,
  idKey: new Uint8Array(32).fill(1),
};
const cursors = new SealedListCursor({ key: KEY });

describe("SealedListCursor", () => {
  it.each(["page-2", "caf\u00e9", "c".repeat(1024)])("gives back %j, on any pod", (cursor) => {
    const sealed = cursors.seal(cursor, OWNER, SESSION);

    expect(sealed).toMatch(/^[\w-]+$/);
    expect(sealed.length).toBeLessThanOrEqual(2048);
    expect(new SealedListCursor({ key: KEY }).open(sealed, OWNER, SESSION)).toBe(cursor);
  });

  it("does not show the upstream's cursor", () => {
    const sealed = cursors.seal("page-marker", OWNER, SESSION);

    expect(Buffer.from(sealed, "base64url").toString("latin1")).not.toContain("page-marker");
  });

  it.each([
    ["workspace", { workspaceId: "workspace-2" }],
    ["agent", { agentId: "agent-2" }],
    ["upstream", { upstreamId: "upstream-2" }],
    ["base URL", { baseUrl: "https://other.example.test/mcp" }],
  ])("refuses a cursor made for another %s", (_name, change) => {
    const sealed = cursors.seal("page-2", OWNER, SESSION);

    expect(cursors.open(sealed, { ...OWNER, ...change }, SESSION)).toBeNull();
  });

  it("refuses a cursor made for another session", () => {
    const sealed = cursors.seal("page-2", OWNER, SESSION);
    const other = { ...SESSION, idKey: new Uint8Array(32).fill(2) };

    expect(cursors.open(sealed, OWNER, other)).toBeNull();
  });

  it("refuses a cursor the gateway did not make", () => {
    const sealed = cursors.seal("page-2", OWNER, SESSION);
    const flipped = (sealed.startsWith("A") ? "B" : "A") + sealed.slice(1);
    const foreign = new SealedListCursor({ key: new Uint8Array(32).fill(8) });

    for (const cursor of ["", "page-2", flipped, `${sealed}=`, sealed.slice(0, -1)]) {
      expect(cursors.open(cursor, OWNER, SESSION), cursor).toBeNull();
    }
    expect(cursors.open(foreign.seal("page-2", OWNER, SESSION), OWNER, SESSION)).toBeNull();
    expect(cursors.open("A".repeat(1_000_000), OWNER, SESSION)).toBeNull();
  });

  it("does not take a session token as a cursor, nor a cursor as a session token", () => {
    const tokens = new SealedSessionToken({ key: KEY, clock: new FixedClock(new Date()) });

    expect(cursors.open(tokens.seal(SESSION, OWNER), OWNER, SESSION)).toBeNull();
    expect(tokens.open(cursors.seal("page-2", OWNER, SESSION), OWNER)).toBeNull();
  });
});
