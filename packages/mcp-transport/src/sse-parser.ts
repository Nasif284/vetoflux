import { TransportFailures, type TransportFailure } from "./transport-failure.ts";
import { UpstreamRequestError } from "./upstream-request-error.ts";

const DEFAULT_EVENT = "message";
// Security: each line costs time, also an empty one, and that blocks every other request.
const MAX_LINES = 100_000;
// Security: every event is parsed as a message, which costs far more than its line.
const MAX_EVENTS = 10_000;
const LINE_END = /\r\n|\r|\n/;

export interface IServerSentEvent {
  /** The event type; `message` when the stream names none. */
  event: string;
  data: string;
}

/** Throws `UpstreamRequestError` for bad UTF-8, an event over the limit or too many lines or events. */
export async function* readServerSentEvents(
  body: AsyncIterable<Uint8Array>,
  maxEventBytes: number,
): AsyncGenerator<IServerSentEvent, void, undefined> {
  let event = "";
  let data: string[] = [];
  let eventBytes = 0;
  let events = 0;
  for await (const line of readLines(body, maxEventBytes)) {
    if (line === "") {
      if (data.length > 0) {
        events += 1;
        if (events > MAX_EVENTS) {
          throw failed(TransportFailures.TOO_LARGE);
        }
        yield { event: event === "" ? DEFAULT_EVENT : event, data: data.join("\n") };
      }
      event = "";
      data = [];
      eventBytes = 0;
      continue;
    }
    const { field, value } = parseLine(line);
    if (field === "event") {
      event = value;
    } else if (field === "data") {
      // The line end counts too, so an endless run of empty data lines also reaches the limit.
      eventBytes += Buffer.byteLength(value) + 1;
      if (eventBytes - 1 > maxEventBytes) {
        throw failed(TransportFailures.TOO_LARGE);
      }
      data.push(value);
    }
  }
}

function parseLine(line: string): { field: string; value: string } {
  const colon = line.indexOf(":");
  if (colon === -1) {
    return { field: line, value: "" };
  }
  return { field: line.slice(0, colon), value: line.slice(colon + 1).replace(/^ /, "") };
}

async function* readLines(
  body: AsyncIterable<Uint8Array>,
  maxEventBytes: number,
): AsyncGenerator<string, void, undefined> {
  // A field name and its separator come on top of the data.
  const maxLineBytes = maxEventBytes + "data: ".length;
  let line = "";
  let lineBytes = 0;
  let lines = 0;
  let endedWithCarriageReturn = false;
  for await (const chunk of decodeUtf8(body)) {
    // A line feed that opens this chunk can be the second half of the line end before it.
    const text = endedWithCarriageReturn && chunk.startsWith("\n") ? chunk.slice(1) : chunk;
    endedWithCarriageReturn = chunk.endsWith("\r");
    const [rest = "", ...nextLines] = text.split(LINE_END);
    lines += nextLines.length;
    if (lines > MAX_LINES) {
      throw failed(TransportFailures.TOO_LARGE);
    }
    line += rest;
    lineBytes += Buffer.byteLength(rest);
    for (const next of nextLines) {
      yield line;
      line = next;
      lineBytes = Buffer.byteLength(next);
    }
    if (lineBytes > maxLineBytes) {
      throw failed(TransportFailures.TOO_LARGE);
    }
  }
}

/** Yields no empty text. */
async function* decodeUtf8(
  body: AsyncIterable<Uint8Array>,
): AsyncGenerator<string, void, undefined> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const decode = (chunk?: Uint8Array): string => {
    try {
      return decoder.decode(chunk, { stream: chunk !== undefined });
    } catch {
      throw failed(TransportFailures.INVALID_RESPONSE);
    }
  };
  for await (const chunk of body) {
    const text = decode(chunk);
    if (text !== "") yield text;
  }
  const last = decode();
  if (last !== "") yield last;
}

function failed(failure: TransportFailure): UpstreamRequestError {
  return new UpstreamRequestError(failure);
}
