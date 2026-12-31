import type {
  ISlotOwner,
  IUpstreamSlots,
} from "../../../application/ports/services/upstream-slots.port.ts";
import { UsageLimit, type IUsageLimits } from "./usage-limit.ts";

export class InProcessUpstreamSlots implements IUpstreamSlots {
  readonly #open: UsageLimit;

  constructor(limits: IUsageLimits) {
    this.#open = new UsageLimit(limits);
  }

  acquire(owner: ISlotOwner): (() => void) | null {
    return this.#open.take(owner);
  }
}
