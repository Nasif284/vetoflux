import type {
  IRequestLimits,
  IRequestOwner,
} from "../../../application/ports/services/request-limits.port.ts";
import { UsageLimit, type IUsageLimits } from "./usage-limit.ts";

export interface IInProcessRequestLimits {
  readonly openRequests: IUsageLimits;
  readonly bodyBytes: Omit<IUsageLimits, "perAgent">;
}

export class InProcessRequestLimits implements IRequestLimits {
  readonly #openRequests: UsageLimit;
  readonly #bodyBytes: UsageLimit;

  constructor({ openRequests, bodyBytes }: IInProcessRequestLimits) {
    this.#openRequests = new UsageLimit(openRequests);
    this.#bodyBytes = new UsageLimit({ ...bodyBytes, perAgent: bodyBytes.perWorkspace });
  }

  openRequest(owner: IRequestOwner): (() => void) | null {
    return this.#openRequests.take(owner);
  }

  receiveBody(owner: IRequestOwner, bytes: number): (() => void) | null {
    return this.#bodyBytes.take(owner, bytes);
  }
}
