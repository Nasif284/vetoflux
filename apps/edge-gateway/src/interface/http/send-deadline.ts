import type { FastifyReply } from "fastify";
import { onRequestEnd } from "./request-end.ts";

export interface ISendLimits {
  /** The time every client has to take its answer. */
  readonly baseMs: number;
  /** A larger answer gets one more millisecond for this many bytes. */
  readonly bytesPerMs: number;
}

/** Security: its own timer, because Node's starts again with every byte that is read or sent. */
export function startSendDeadline(
  reply: FastifyReply,
  bytes: number,
  { baseMs, bytesPerMs }: ISendLimits,
  onCutOff: () => void,
): void {
  const { raw } = reply;
  const maxMs = baseMs + Math.ceil(bytes / bytesPerMs);
  const check = (): void => {
    // Behind another answer on the same connection, which has a deadline of its own.
    if (raw.socket === null) {
      timer = setTimeout(check, maxMs);
      return;
    }
    onCutOff();
    raw.destroy();
  };
  let timer = setTimeout(check, maxMs);
  onRequestEnd(reply, () => {
    clearTimeout(timer);
  });
}
