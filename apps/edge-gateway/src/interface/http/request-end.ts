import type { ServerResponse } from "node:http";
import { finished } from "node:stream";
import type { FastifyReply } from "fastify";

type EndListener = (wasAnswered: boolean) => void;

const listenersByResponse = new WeakMap<ServerResponse, EndListener[]>();

/** Calls back once: with true when the answer was sent, with false when the client left first. */
export function onRequestEnd({ raw }: FastifyReply, listener: EndListener): void {
  const known = listenersByResponse.get(raw);
  if (known !== undefined) {
    known.push(listener);
    return;
  }
  const listeners = [listener];
  // One shared `finished`, because each adds several listeners to the response.
  listenersByResponse.set(raw, listeners);
  // Fastify's onResponse hook never runs for a client that leaves while its body is still owed.
  finished(raw, (error) => {
    const wasAnswered = error === undefined || error === null;
    listeners.forEach((notify) => {
      notify(wasAnswered);
    });
  });
}
