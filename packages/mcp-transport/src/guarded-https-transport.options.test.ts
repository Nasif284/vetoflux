import { getEventListeners } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { inspect } from "node:util";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  createHttpsFixture,
  exchange,
  expectFailure,
  fakeResolver,
  neverAnswer,
  neverEndBody,
  readBody,
  rejectionOf,
  type FakeHttpsHandler,
} from "../test/https-fixtures.ts";
import { TransportFailures } from "./transport-failure.ts";

const SILENCE_MS = 300;
// Far above the silence limit, so only the silence limit can end a request this early.
const OPERATION_MS = 3000;
const TOO_LATE_MS = 1500;
const BIG_BODY_BYTES = 3 * 1024 * 1024;

const fixture = createHttpsFixture();
const { startServer, openOperation } = fixture;

afterEach(async () => {
  await fixture.closeAll();
});
afterAll(() => {
  fixture.restoreCertificates();
});

const trickle =
  (chunks: number, everyMs: number): FakeHttpsHandler =>
  (_request, response) => {
    response.writeHead(200);
    let sent = 0;
    const timer = setInterval(() => {
      response.write("x");
      sent += 1;
      if (sent === chunks) {
        clearInterval(timer);
        response.end();
      }
    }, everyMs);
    response.once("close", () => {
      clearInterval(timer);
    });
  };

const limits = { silenceMs: SILENCE_MS, operationMs: OPERATION_MS };

async function expectSilenceTimeout(work: () => Promise<unknown>): Promise<void> {
  const startedAt = Date.now();
  await expectFailure(work(), TransportFailures.TIMEOUT);
  expect(Date.now() - startedAt).toBeLessThan(TOO_LATE_MS);
}

describe("GuardedHttpsTransport user agent", () => {
  it("sends the user agent it was built with", async () => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port, { userAgent: "vetoflux-gateway/1" });

    await exchange(operation, get);

    expect(server.requests[0]?.headers["user-agent"]).toBe("vetoflux-gateway/1");
  });

  it("does not let a caller header replace the user agent", async () => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port, { userAgent: "vetoflux-gateway/1" });

    await exchange(operation, { ...get, headers: { "User-Agent": "agent-chosen/9" } });

    expect(server.requests[0]?.headers["user-agent"]).toBe("vetoflux-gateway/1");
  });
});

describe("GuardedHttpsTransport silence limit", () => {
  it("times out when connected and no response headers come", async () => {
    const server = await startServer(neverAnswer);
    const { operation, get } = openOperation(server.port, { limits });

    await expectSilenceTimeout(() => operation.request(get));
    expect(server.requests).toHaveLength(1);
  });

  it("times out when a body goes quiet mid-way", async () => {
    const server = await startServer(neverEndBody);
    const { operation, get } = openOperation(server.port, { limits });

    await expectSilenceTimeout(async () => readBody(await operation.request(get)));
  });

  it("times out on a quiet body after a slow consumer starts reading", async () => {
    const server = await startServer(neverEndBody);
    const { operation, get } = openOperation(server.port, { limits });
    const response = await operation.request(get);
    await sleep(SILENCE_MS * 2);

    await expectSilenceTimeout(() => readBody(response));
  });

  it("does not fail while bytes keep arriving, however long the whole body takes", async () => {
    const server = await startServer(trickle(6, 100));
    const { operation, get } = openOperation(server.port, { limits });

    const { body } = await exchange(operation, get);

    expect(body.toString("utf8")).toBe("xxxxxx");
  });

  it("does not count time before the consumer starts reading", async () => {
    const server = await startServer((_request, response) => {
      response.end(Buffer.alloc(BIG_BODY_BYTES, "a"));
    });
    const { operation, get } = openOperation(server.port, { limits });
    const response = await operation.request(get);

    await sleep(SILENCE_MS * 3);

    expect(await readBody(response)).toHaveLength(BIG_BODY_BYTES);
  });

  it("does not count time while the consumer pauses between chunks", async () => {
    const server = await startServer((_request, response) => {
      response.end(Buffer.alloc(BIG_BODY_BYTES, "a"));
    });
    const { operation, get } = openOperation(server.port, { limits });
    const response = await operation.request(get);
    let received = 0;
    let hasPaused = false;

    for await (const chunk of response.body) {
      received += chunk.length;
      if (!hasPaused) {
        hasPaused = true;
        await sleep(SILENCE_MS * 3);
      }
    }

    expect(received).toBe(BIG_BODY_BYTES);
  });

  it("does not count the time spent connecting", async () => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port, {
      resolveHost: fakeResolver(["127.0.0.1"], SILENCE_MS * 2).resolveHost,
      limits,
    });

    expect((await exchange(operation, get)).status).toBe(200);
  });

  it("changes nothing when silenceMs is left out", async () => {
    const server = await startServer((_request, response) => {
      setTimeout(() => response.writeHead(200).end("late"), SILENCE_MS * 2);
    });
    const { operation, get } = openOperation(server.port);

    const { body } = await exchange(operation, get);

    expect(body.toString("utf8")).toBe("late");
  });
});

describe("GuardedHttpsTransport abort signal", () => {
  it("fails as aborted while waiting for headers and closes the socket", async () => {
    const server = await startServer(neverAnswer);
    const controller = new AbortController();
    const { operation, get } = openOperation(server.port, { signal: controller.signal });
    const rejection = rejectionOf(operation.request(get));
    await vi.waitFor(() => {
      expect(server.requests).toHaveLength(1);
    });

    controller.abort(new Error("reason-that-must-not-leak"));
    const error = await rejection;

    expect(error.failure).toBe(TransportFailures.ABORTED);
    expect(error.cause).toBeUndefined();
    expect(inspect(error, { depth: null })).not.toContain("reason-that-must-not-leak");
    await vi.waitFor(() => {
      expect(server.openConnections).toBe(0);
    });
  });

  it("fails as aborted in the middle of a body and closes the socket", async () => {
    const server = await startServer(neverEndBody);
    const controller = new AbortController();
    const { operation, get } = openOperation(server.port, { signal: controller.signal });
    const response = await operation.request(get);
    const rejection = rejectionOf(readBody(response));

    controller.abort();

    expect((await rejection).failure).toBe(TransportFailures.ABORTED);
    await vi.waitFor(() => {
      expect(server.openConnections).toBe(0);
    });
  });

  it("opens no connection when the signal is already aborted", async () => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port, { signal: AbortSignal.abort() });

    await expectFailure(operation.request(get), TransportFailures.ABORTED);
    expect(server.connections).toBe(0);
  });

  it("refuses further requests once aborted", async () => {
    const server = await startServer();
    const controller = new AbortController();
    const { operation, get } = openOperation(server.port, { signal: controller.signal });
    await exchange(operation, get);

    controller.abort();

    await expectFailure(operation.request(get), TransportFailures.ABORTED);
    expect(server.connections).toBe(1);
  });

  it("removes its listener from the signal on close()", async () => {
    const server = await startServer(neverEndBody);
    const controller = new AbortController();
    const { operation, get } = openOperation(server.port, { signal: controller.signal });
    const response = await operation.request(get);
    const rejection = rejectionOf(readBody(response));
    expect(getEventListeners(controller.signal, "abort").length).toBeGreaterThan(0);

    operation.close();
    await rejection;

    await vi.waitFor(() => {
      expect(getEventListeners(controller.signal, "abort")).toEqual([]);
    });
  });

  it("ignores an abort that comes after close()", async () => {
    const server = await startServer();
    const controller = new AbortController();
    const { operation, get } = openOperation(server.port, { signal: controller.signal });
    await exchange(operation, get);
    operation.close();

    controller.abort();

    await expectFailure(operation.request(get), TransportFailures.UNREACHABLE);
    expect(server.connections).toBe(1);
  });
});

it("closes the connection of a discarded answer at once, and keeps the operation usable", async () => {
  const server = await startServer(neverEndBody);
  const { operation, get } = openOperation(server.port);

  const response = await operation.request({ ...get, discardsBody: true });

  expect(response.status).toBe(200);
  await expect(readBody(response)).resolves.toHaveLength(0);
  await vi.waitFor(() => {
    expect(server.openConnections).toBe(0);
  });
  await expect(operation.request(get)).resolves.toMatchObject({ status: 200 });
});

describe("GuardedHttpsTransport work an upstream can cause", () => {
  const pieces =
    (count: number, bytes: number): FakeHttpsHandler =>
    (_request, response) => {
      response.writeHead(200);
      for (let piece = 0; piece < count; piece += 1) response.write("x".repeat(bytes));
      response.end();
    };
  const hints =
    (count: number): FakeHttpsHandler =>
    (_request, response) => {
      for (let hint = 0; hint < count; hint += 1) {
        response.writeEarlyHints({ link: "</style.css>; rel=preload" });
      }
      response.writeHead(200).end("ok");
    };

  it.each([
    [9_000, 1],
    [15_000, 256],
  ])("reads a body in %i pieces of %i bytes", async (count, bytes) => {
    const server = await startServer(pieces(count, bytes));
    const { operation, get } = openOperation(server.port);

    expect((await exchange(operation, get)).body).toHaveLength(count * bytes);
  });

  it("refuses a body in too many small pieces", async () => {
    const server = await startServer(pieces(11_000, 1));
    const { operation, get } = openOperation(server.port);

    await expectFailure(exchange(operation, get), TransportFailures.TOO_LARGE);
  });

  it("counts the pieces of all bodies of one operation together", async () => {
    const server = await startServer(pieces(6_000, 1));
    const { operation, get } = openOperation(server.port);
    await exchange(operation, get);

    await expectFailure(exchange(operation, get), TransportFailures.TOO_LARGE);
  });

  it("accepts a few informational answers", async () => {
    const server = await startServer(hints(10));
    const { operation, get } = openOperation(server.port);

    expect((await exchange(operation, get)).status).toBe(200);
  });

  it("refuses more than 10 informational answers", async () => {
    const server = await startServer(hints(11));
    const { operation, get } = openOperation(server.port);

    await expectFailure(exchange(operation, get), TransportFailures.INVALID_RESPONSE);
  });
});
