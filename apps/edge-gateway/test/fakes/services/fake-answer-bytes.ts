import type {
  IAnswerBytes,
  IAnswerOwner,
} from "../../../src/application/ports/services/answer-bytes.port.ts";

export class FakeAnswerBytes implements IAnswerBytes {
  /** Bytes from upstreams that still fit. */
  room = Infinity;
  readonly receivedFor: IAnswerOwner[] = [];
  received = 0;
  /** Bytes of finished answers that are not sent yet. */
  waiting = 0;

  receive(owner: IAnswerOwner, bytes: number): (() => void) | null {
    if (this.received + bytes > this.room) {
      return null;
    }
    this.receivedFor.push(owner);
    this.received += bytes;
    return () => {
      this.received -= bytes;
    };
  }

  hold(_owner: IAnswerOwner, bytes: number): () => void {
    this.waiting += bytes;
    return () => {
      this.waiting -= bytes;
    };
  }
}
