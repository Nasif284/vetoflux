import { describe, expect, it } from "vitest";
import { TransportFailures } from "./transport-failure.ts";
import { UpstreamRequestError } from "./upstream-request-error.ts";
import { readServerSentEvents, type IServerSentEvent } from "./sse-parser.ts";

const LIMIT = 1024;
const SMALL_LIMIT = 10;
const BOM = "\ufeff";

async function* bodyOf(chunks: readonly Uint8Array[]): AsyncGenerator<Uint8Array> {
  for (const chunk of chunks) {
    await Promise.resolve();
    yield chunk;
  }
}

async function collect(
  body: AsyncIterable<Uint8Array>,
  maxEventBytes: number = LIMIT,
): Promise<IServerSentEvent[]> {
  const events: IServerSentEvent[] = [];
  for await (const event of readServerSentEvents(body, maxEventBytes)) events.push(event);
  return events;
}

const read = (text: string, maxEventBytes: number = LIMIT) =>
  collect(bodyOf([Buffer.from(text)]), maxEventBytes);

const message = (data: string): IServerSentEvent => ({ event: "message", data });

async function rejectionOf(work: Promise<unknown>): Promise<UpstreamRequestError> {
  const reason = await work.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(reason).toBeInstanceOf(UpstreamRequestError);
  return reason as UpstreamRequestError;
}

async function expectTooLarge(work: Promise<unknown>): Promise<void> {
  expect((await rejectionOf(work)).failure).toBe(TransportFailures.TOO_LARGE);
}

describe("readServerSentEvents limits and bad input", () => {
  it("refuses bytes that are not UTF-8", async () => {
    const bytes = Buffer.concat([Buffer.from("data: "), Buffer.from([0xff, 0xfe, 0x0a, 0x0a])]);

    const error = await rejectionOf(collect(bodyOf([bytes])));

    expect(error.failure).toBe(TransportFailures.INVALID_RESPONSE);
  });

  it.each([
    ["empty lines", "\n"],
    ["comments", ":\n"],
    ["tiny events", "data:x\n\n"],
  ])("refuses a stream of endless %s", async (_name, line) => {
    const chunk = Buffer.from(line.repeat(20_000));

    await expectTooLarge(collect(bodyOf(Array<Buffer>(10).fill(chunk))));
  });

  it("reads a stream of 100,000 lines", async () => {
    expect(await read(":\n".repeat(99_998) + "data:x\n\n")).toEqual([message("x")]);
  });

  it("reads a stream of 10,000 events, and refuses one with more", async () => {
    const events = "data:x\n\n".repeat(10_000);

    expect(await read(events)).toHaveLength(10_000);
    await expectTooLarge(read(`${events}data:x\n\n`));
  });

  it("reads data of exactly the limit", async () => {
    const data = "a".repeat(SMALL_LIMIT);

    expect(await read(`data: ${data}\n\n`, SMALL_LIMIT)).toEqual([message(data)]);
  });

  it("refuses event data over the limit", async () => {
    await expectTooLarge(read(`data: ${"a".repeat(SMALL_LIMIT + 1)}\n\n`, SMALL_LIMIT));
  });

  it("refuses data over the limit spread over many data lines", async () => {
    await expectTooLarge(read(`${"data: aaa\n".repeat(20)}\n`, SMALL_LIMIT));
  });

  it("counts the limit in bytes, not characters", async () => {
    await expectTooLarge(read(`data: ${"\u00e9".repeat(6)}\n\n`, SMALL_LIMIT));
  });

  it("stops reading a line that never ends", async () => {
    let pulled = 0;
    async function* endless(): AsyncGenerator<Uint8Array> {
      yield Buffer.from("data: ");
      while (pulled < 10_000) {
        await Promise.resolve();
        pulled += 1;
        yield Buffer.alloc(64, "a");
      }
    }

    await expectTooLarge(collect(endless(), SMALL_LIMIT));

    expect(pulled).toBeLessThan(100);
  });

  it("applies the limit to each event, not to the stream", async () => {
    const events = await read("data: aaaaaaaa\n\ndata: bbbbbbbb\n\n", SMALL_LIMIT);

    expect(events).toEqual([message("aaaaaaaa"), message("bbbbbbbb")]);
  });

  it("passes on the failure of the body unchanged", async () => {
    const failure = new UpstreamRequestError(TransportFailures.TIMEOUT);
    async function* broken(): AsyncGenerator<Uint8Array> {
      yield Buffer.from("data: a\n");
      await Promise.resolve();
      throw failure;
    }

    expect(await rejectionOf(collect(broken()))).toBe(failure);
  });
});

describe("readServerSentEvents format", () => {
  it("gives one event for each blank line, with the default type message", async () => {
    const events = await read("data: a\n\nevent: endpoint\ndata: /x\n\ndata: b\n\n");

    expect(events).toEqual([message("a"), { event: "endpoint", data: "/x" }, message("b")]);
  });

  it("joins the data lines of one event with a newline", async () => {
    expect(await read("data: a\ndata: b\ndata: c\n\n")).toEqual([message("a\nb\nc")]);
  });

  it("ignores comments, id, retry and unknown fields", async () => {
    const events = await read(": ping\nid: 7\nretry: 100\nother: x\ndata: a\n: more\n\n");

    expect(events).toEqual([message("a")]);
  });

  it("removes only one space after the colon", async () => {
    const events = await read("data:a\n\ndata:  b\n\n");

    expect(events).toEqual([message("a"), message(" b")]);
  });

  it.each([
    { name: "LF", end: "\n" },
    { name: "CR LF", end: "\r\n" },
    { name: "CR", end: "\r" },
  ])("reads $name line endings", async ({ end }) => {
    const text = ["event: x", "data: a", "data: b", "", ""].join(end);

    expect(await read(text)).toEqual([{ event: "x", data: "a\nb" }]);
  });

  it.each([
    { name: "a CR LF", text: "data: a\r\ndata: b\r\n\r\n", data: "a\nb" },
    {
      name: "a UTF-8 character",
      text: "data: \u00e9\u20ac\u{1f600}\n\n",
      data: "\u00e9\u20ac\u{1f600}",
    },
  ])("reads $name split across two chunks at any byte", async ({ text, data }) => {
    const bytes = Buffer.from(text);
    for (let at = 1; at < bytes.length; at += 1) {
      const chunks = [bytes.subarray(0, at), bytes.subarray(at)];

      expect(await collect(bodyOf(chunks)), `split at ${String(at)}`).toEqual([message(data)]);
    }
  });

  it("gives the same events when the stream arrives one byte at a time", async () => {
    const text = `${BOM}: hi\r\nevent: endpoint\r\ndata: /x\r\n\r\ndata: \u20ac\rdata: 2\r\rdata: z\n\n`;
    const single = [...Buffer.from(text)].map((byte) => Uint8Array.of(byte));
    const expected = [{ event: "endpoint", data: "/x" }, message("\u20ac\n2"), message("z")];

    expect(await collect(bodyOf(single))).toEqual(expected);
    expect(await read(text)).toEqual(expected);
  });

  it("ignores a leading byte order mark", async () => {
    expect(await read(`${BOM}data: a\n\n`)).toEqual([message("a")]);
  });

  it("does not give an event without data, and forgets its type", async () => {
    expect(await read("event: ping\n\ndata: a\n\n")).toEqual([message("a")]);
  });

  it.each([
    { name: "without a blank line", tail: "data: b\n" },
    { name: "without a line end", tail: "data: b" },
  ])("drops an unfinished last event $name", async ({ tail }) => {
    expect(await read(`data: a\n\n${tail}`)).toEqual([message("a")]);
  });
});
