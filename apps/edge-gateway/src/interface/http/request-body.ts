import type { Readable } from "node:stream";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";

const FIRST_STEP_BYTES = 64 * 1024;
const BASE_TIME_MS = 5_000;
const BYTES_PER_MS = 256 * 1.024;

export interface IReadBodyOptions {
  readonly declaredBytes: number;
  /** The longest time until the body is complete. */
  readonly maxMs: number;
  /** Counts more memory for this body; false when none is left. */
  readonly takeBytes: (bytes: number) => boolean;
}

/** The longest time a body of this size may take. */
export function bodyTimeMs(declaredBytes: number): number {
  return BASE_TIME_MS + Math.ceil(declaredBytes / BYTES_PER_MS);
}

/** Security: one buffer for the whole body, because Node keeps an object for every piece. */
export function readBody(
  stream: Readable,
  { declaredBytes, maxMs, takeBytes }: IReadBodyOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    let received = 0;

    const onData = (piece: Buffer): void => {
      const needed = received + piece.length;
      if (needed > buffer.length) {
        const size = Math.max(
          needed,
          Math.min(declaredBytes, Math.max(FIRST_STEP_BYTES, buffer.length * 2)),
        );
        // Security: counted as it arrives, so announcing a large body takes nothing from others.
        if (!takeBytes(size - buffer.length)) {
          stop();
          const cause = new Error("Too many body bytes are held");
          reject(EdgeGatewayErrors.gatewayUnavailable(cause));
          return;
        }
        const larger = Buffer.allocUnsafe(size);
        buffer.copy(larger, 0, 0, received);
        buffer = larger;
      }
      piece.copy(buffer, received);
      received = needed;
    };
    const onEnd = (): void => {
      stop();
      resolve(buffer.subarray(0, received));
    };
    const onCutOff = (): void => {
      stop();
      reject(EdgeGatewayErrors.requestInvalid());
    };
    const timer = setTimeout(() => {
      onCutOff();
      stream.destroy();
    }, maxMs);
    const stop = (): void => {
      clearTimeout(timer);
      stream.pause();
      stream.off("data", onData).off("end", onEnd).off("close", onCutOff);
    };
    // Without a listener, a connection that breaks later could crash the process.
    stream.on("error", onCutOff);
    stream.on("data", onData).once("end", onEnd).once("close", onCutOff);
  });
}
