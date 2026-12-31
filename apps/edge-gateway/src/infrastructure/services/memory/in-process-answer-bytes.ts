import type {
  IAnswerBytes,
  IAnswerOwner,
} from "../../../application/ports/services/answer-bytes.port.ts";
import { UsageLimit, type IUsageLimits } from "./usage-limit.ts";

export class InProcessAnswerBytes implements IAnswerBytes {
  readonly #bytes: UsageLimit;

  constructor(limits: IUsageLimits) {
    this.#bytes = new UsageLimit(limits);
  }

  receive(owner: IAnswerOwner, bytes: number): (() => void) | null {
    return this.#bytes.take(owner, bytes);
  }

  hold(owner: IAnswerOwner, bytes: number): () => void {
    return this.#bytes.hold(owner, bytes);
  }
}
