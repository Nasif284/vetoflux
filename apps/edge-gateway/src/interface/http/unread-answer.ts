import type { FastifyReply } from "fastify";

/** Closes the connection when the client takes no byte of a waiting answer for this long. */
export function closeWhenUnread({ raw }: FastifyReply, limitMs: number, onClose: () => void): void {
  // Node restarts this timer whenever the client has taken some of the waiting bytes.
  raw.setTimeout(limitMs, () => {
    if (raw.writableLength > 0) {
      onClose();
      raw.destroy();
    } else {
      // Nothing waits for the client: its body or the upstream's answer is still on the way.
      raw.socket?.setTimeout(limitMs);
    }
  });
}
