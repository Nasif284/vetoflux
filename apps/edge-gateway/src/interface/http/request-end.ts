import { finished } from "node:stream";
import type { FastifyReply } from "fastify";

/** Calls back once: with true when the answer was sent, with false when the client left first. */
export function onRequestEnd(reply: FastifyReply, listener: (wasAnswered: boolean) => void): void {
  // Fastify's onResponse hook never runs for a client that leaves while its body is still owed.
  finished(reply.raw, (error) => {
    listener(error === undefined || error === null);
  });
}
