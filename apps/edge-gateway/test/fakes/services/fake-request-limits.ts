import type {
  IRequestLimits,
  IRequestOwner,
} from "../../../src/application/ports/services/request-limits.port.ts";

export class FakeRequestLimits implements IRequestLimits {
  refusesRequests = false;
  refusesBodies = false;
  readonly openedFor: IRequestOwner[] = [];
  readonly bodies: number[] = [];
  openRequests = 0;
  heldBytes = 0;

  openRequest(owner: IRequestOwner): (() => void) | null {
    if (this.refusesRequests) {
      return null;
    }
    this.openedFor.push(owner);
    this.openRequests += 1;
    return once(() => {
      this.openRequests -= 1;
    });
  }

  receiveBody(_owner: IRequestOwner, bytes: number): (() => void) | null {
    if (this.refusesBodies) {
      return null;
    }
    this.bodies.push(bytes);
    this.heldBytes += bytes;
    return once(() => {
      this.heldBytes -= bytes;
    });
  }
}

function once(giveBack: () => void): () => void {
  let isGivenBack = false;
  return () => {
    if (!isGivenBack) {
      isGivenBack = true;
      giveBack();
    }
  };
}
