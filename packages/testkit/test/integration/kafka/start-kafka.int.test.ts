import { connect } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startKafka, type IStartedKafka } from "../../../src/kafka/start-kafka.ts";

const SOCKET_TIMEOUT_MS = 5_000;
const CORRELATION_ID = 7;
const API_METADATA = 3;

/** Sends one Metadata v4 request (no topics, no auto-create) and returns the first broker listed. */
function advertisedBroker(bootstrapServer: string): Promise<string> {
  const [host, port] = bootstrapServer.split(":");
  const request = Buffer.alloc(19);
  request.writeInt32BE(15, 0);
  request.writeInt16BE(API_METADATA, 4);
  request.writeInt16BE(4, 6);
  request.writeInt32BE(CORRELATION_ID, 8);
  request.writeInt16BE(-1, 12);
  request.writeInt32BE(0, 14);
  request.writeInt8(0, 18);

  return new Promise((resolve, reject) => {
    let reply = Buffer.alloc(0);
    const socket = connect({ host, port: Number(port) }, () => {
      socket.write(request);
    });
    socket.setTimeout(SOCKET_TIMEOUT_MS, () => {
      socket.destroy(new Error("kafka socket timed out"));
    });
    socket.on("data", (chunk: Buffer) => {
      reply = Buffer.concat([reply, chunk]);
      if (reply.length < 4 || reply.length < 4 + reply.readInt32BE(0)) {
        return;
      }
      // size, correlation id, throttle time, broker count, node id, host, port
      const hostLength = reply.readInt16BE(20);
      const brokerHost = reply.toString("utf8", 22, 22 + hostLength);
      resolve(`${brokerHost}:${String(reply.readInt32BE(22 + hostLength))}`);
      socket.destroy();
    });
    socket.on("error", reject);
    socket.on("close", () => {
      reject(new Error("closed without an answer"));
    });
  });
}

describe("startKafka", () => {
  let kafka: IStartedKafka;

  beforeAll(async () => {
    kafka = await startKafka();
  });

  afterAll(async () => {
    await kafka.stop();
  });

  it("advertises the address it is reached on", async () => {
    expect(await advertisedBroker(kafka.bootstrapServer)).toBe(kafka.bootstrapServer);
  });

  it("lists a topic after creating it", async () => {
    await kafka.createTopic("audit.events", { partitions: 3 });

    expect(await kafka.topicNames()).toContain("audit.events");
  });

  it("is unreachable after disconnect and reachable after reconnect", async () => {
    await kafka.disconnect();
    // Where localhost is IPv4 and IPv6, the error has this code but an empty message.
    await expect(advertisedBroker(kafka.bootstrapServer)).rejects.toMatchObject({
      code: "ECONNREFUSED",
    });

    await kafka.reconnect();

    expect(await advertisedBroker(kafka.bootstrapServer)).toBe(kafka.bootstrapServer);
  });

  it("gives each call its own broker", async () => {
    const other = await startKafka();
    try {
      await kafka.createTopic("only.first", { partitions: 1 });

      expect(other.bootstrapServer).not.toBe(kafka.bootstrapServer);
      expect(await other.topicNames()).not.toContain("only.first");
    } finally {
      await other.stop();
    }
  });
});
