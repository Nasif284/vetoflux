import { randomUUID } from "node:crypto";
import { Consumer, type Message } from "@platformatic/kafka";
import { decodeEventEnvelope, type EventEnvelope } from "@vetoflux/events";

const READ_LIMIT_MS = 20_000;
/** How long the topic must stay quiet, so a message too many is seen as well. */
const QUIET_MS = 500;

/** Reads a topic from its start until it holds the expected number of messages and is quiet. */
export async function readMessages(
  bootstrapServer: string,
  topic: string,
  expected: number,
): Promise<Message[]> {
  const [host = "", port = ""] = bootstrapServer.split(":");
  const consumer = new Consumer({
    clientId: "relay-test-reader",
    groupId: `relay-test-${randomUUID()}`,
    bootstrapBrokers: [{ host, port: Number(port) }],
    // A new broker refuses consumer groups until its group storage is ready.
    retries: 20,
  });
  const messages: Message[] = [];
  try {
    const stream = await consumer.consume({
      topics: [topic],
      mode: "earliest",
      autocommit: false,
      maxWaitTime: 100,
    });
    await new Promise<void>((resolve, reject) => {
      let quiet: NodeJS.Timeout | undefined;
      const tooLate = setTimeout(() => {
        reject(
          new Error(`read ${String(messages.length)} of ${String(expected)} messages in ${topic}`),
        );
      }, READ_LIMIT_MS);
      const done = (): void => {
        clearTimeout(tooLate);
        resolve();
      };
      const waitForQuiet = (): void => {
        clearTimeout(quiet);
        if (messages.length >= expected) {
          quiet = setTimeout(done, QUIET_MS);
        }
      };
      stream.on("error", reject);
      stream.on("data", (message: Message) => {
        messages.push(message);
        waitForQuiet();
      });
      waitForQuiet();
    });
    await stream.close();
  } finally {
    await consumer.close(true);
  }
  return messages;
}

export async function readEnvelopes(
  bootstrapServer: string,
  topic: string,
  expected: number,
): Promise<EventEnvelope[]> {
  const messages = await readMessages(bootstrapServer, topic, expected);
  return messages.map((message) => decodeEventEnvelope(message.value));
}

/** What a consumer keeps: the first copy of every event, in the order they arrived. */
export function firstCopies(envelopes: readonly EventEnvelope[]): string[] {
  return [...new Set(envelopes.map((envelope) => envelope.eventId))];
}
