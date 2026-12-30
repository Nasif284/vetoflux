import type { ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { finished } from "node:stream";
import type { FastifyReply } from "fastify";

type EndListener = (wasAnswered: boolean) => void;

const endsByResponse = new WeakMap<ServerResponse, RequestEnd>();
const openEndsBySocket = new WeakMap<Socket, Set<RequestEnd>>();

/** Calls back once: with true when the answer was sent, with false when the client left first. */
export function onRequestEnd({ raw }: FastifyReply, listener: EndListener): void {
  let end = endsByResponse.get(raw);
  if (end === undefined) {
    end = new RequestEnd();
    endsByResponse.set(raw, end);
    watch(raw, end);
  }
  end.listen(listener);
}

/** Remembers how a request ended, so a listener that comes too late still hears of it. */
class RequestEnd {
  #wasAnswered: boolean | null = null;
  #listeners: EndListener[] = [];

  listen(listener: EndListener): void {
    if (this.#wasAnswered === null) {
      this.#listeners.push(listener);
    } else {
      listener(this.#wasAnswered);
    }
  }

  reach(wasAnswered: boolean): void {
    if (this.#wasAnswered !== null) {
      return;
    }
    this.#wasAnswered = wasAnswered;
    const listeners = this.#listeners;
    this.#listeners = [];
    listeners.forEach((notify) => {
      notify(wasAnswered);
    });
  }
}

function watch(raw: ServerResponse, end: RequestEnd): void {
  const { socket } = raw.req;
  if (socket.destroyed) {
    end.reach(false);
    return;
  }
  const openEnds = openEndsOf(socket);
  openEnds.add(end);
  // Fastify's onResponse hook never runs for a client that leaves while its body is still owed.
  finished(raw, (error) => {
    openEnds.delete(end);
    end.reach(error === undefined || error === null);
  });
}

function openEndsOf(socket: Socket): Set<RequestEnd> {
  const known = openEndsBySocket.get(socket);
  if (known !== undefined) {
    return known;
  }
  const openEnds = new Set<RequestEnd>();
  openEndsBySocket.set(socket, openEnds);
  // Security: Node never ends the pipelined requests that wait behind another on a closed socket.
  socket.once("close", () => {
    openEnds.forEach((end) => {
      end.reach(false);
    });
  });
  return openEnds;
}
