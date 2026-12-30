import { PassThrough } from "node:stream";
import type { FastifyReply } from "fastify";
import { HttpStatus } from "./http-status.ts";
import type { JsonRpcMessage } from "./presenters/mcp.presenter.ts";

/** An answer sent as server-sent events, which starts only when it is needed. */
export class EventStream {
  readonly #reply: FastifyReply;
  #body: PassThrough | null = null;

  constructor(reply: FastifyReply) {
    this.#reply = reply;
  }

  get hasStarted(): boolean {
    return this.#body !== null;
  }

  start(): void {
    if (this.#body !== null) {
      return;
    }
    this.#body = new PassThrough();
    void this.#reply
      .status(HttpStatus.OK)
      .header("content-type", "text/event-stream")
      .header("cache-control", "no-store")
      .send(this.#body);
  }

  /** Does nothing before the start, and after the agent has left. */
  write(message: JsonRpcMessage): void {
    if (this.#body?.writable === true) {
      this.#body.write(`event: message\ndata: ${JSON.stringify(message)}\n\n`);
    }
  }

  end(message: JsonRpcMessage): void {
    this.write(message);
    this.#body?.end();
  }
}
