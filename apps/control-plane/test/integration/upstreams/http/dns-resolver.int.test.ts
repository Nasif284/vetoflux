import { createSocket, type Socket } from "node:dgram";
import type { LookupAddress } from "node:dns";
import { once } from "node:events";
import { afterEach, describe, expect, it } from "vitest";
import { createDnsResolver } from "../../../../src/modules/upstreams/infrastructure/services/http/dns-resolver.ts";

const TYPE_A = 1;
const HEADER_BYTES = 12;
const V4 = Buffer.from([93, 184, 215, 14]);
const V6 = Buffer.from("260628000021f00000000000000000cb".slice(0, 32), "hex");
const LIMIT_MS = 400;

type Answer = "address" | "none" | "silence";

/** Answers one question with one record, with no record, or not at all. */
function respond(query: Buffer, answer: { v4: Answer; v6: Answer }): Buffer | null {
  const type = query.readUInt16BE(query.indexOf(0, HEADER_BYTES) + 1);
  const wanted = type === TYPE_A ? answer.v4 : answer.v6;
  if (wanted === "silence") {
    return null;
  }
  const question = query.subarray(HEADER_BYTES, query.indexOf(0, HEADER_BYTES) + 5);
  const address = type === TYPE_A ? V4 : V6;
  const header = Buffer.from([query[0] ?? 0, query[1] ?? 0, 0x81, 0x80, 0, 1, 0, 0, 0, 0, 0, 0]);
  if (wanted === "none") {
    return Buffer.concat([header, question]);
  }
  header.writeUInt16BE(1, 6);
  const record = Buffer.from([0xc0, 0x0c, 0, type, 0, 1, 0, 0, 0, 60, 0, address.length]);
  return Buffer.concat([header, question, record, address]);
}

describe("createDnsResolver", () => {
  const sockets: Socket[] = [];

  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.close();
  });

  async function serverThatAnswers(answer: { v4: Answer; v6: Answer }): Promise<string> {
    const socket = createSocket("udp4");
    sockets.push(socket);
    socket.on("message", (query, from) => {
      const reply = respond(query, answer);
      if (reply !== null) socket.send(reply, from.port, from.address);
    });
    socket.bind(0, "127.0.0.1");
    await once(socket, "listening");
    return `127.0.0.1:${String(socket.address().port)}`;
  }

  function resolve(server: string, hostname = "mcp.example.com") {
    const resolveHost = createDnsResolver({ limitMs: LIMIT_MS, servers: [server] });
    const startedAt = performance.now();
    return new Promise<{ error: Error | null; addresses: LookupAddress[]; tookMs: number }>(
      (done) => {
        resolveHost(hostname, { all: true }, (error, addresses) => {
          done({ error, addresses, tookMs: performance.now() - startedAt });
        });
      },
    );
  }

  it("returns every address of the host, IPv4 first", async () => {
    const { error, addresses } = await resolve(
      await serverThatAnswers({ v4: "address", v6: "address" }),
    );

    expect(error).toBeNull();
    expect(addresses.map(({ family }) => family)).toEqual([4, 6]);
    expect(addresses[0]?.address).toBe("93.184.215.14");
  });

  it("returns the one family that exists", async () => {
    const { error, addresses } = await resolve(
      await serverThatAnswers({ v4: "none", v6: "address" }),
    );

    expect(error).toBeNull();
    expect(addresses.map(({ family }) => family)).toEqual([6]);
  });

  it("fails when the host has no address", async () => {
    const { error, addresses } = await resolve(await serverThatAnswers({ v4: "none", v6: "none" }));

    expect(error).toBeInstanceOf(Error);
    expect(addresses).toEqual([]);
  });

  it.each([
    { name: "never answers", answer: { v4: "silence", v6: "silence" } },
    { name: "answers only for IPv4", answer: { v4: "address", v6: "silence" } },
  ] as const)("ends at its time limit when the server $name", async ({ answer }) => {
    const { error, addresses, tookMs } = await resolve(await serverThatAnswers(answer));

    expect(error).toBeInstanceOf(Error);
    expect(addresses).toEqual([]);
    expect(tookMs).toBeLessThan(LIMIT_MS * 3);
  });
});
