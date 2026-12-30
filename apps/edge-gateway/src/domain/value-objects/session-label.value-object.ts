import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";

const PRINTABLE_ASCII = /^[\x20-\x7e]{1,128}$/;

/** What an agent sent in `x-vetoflux-session`: 1 to 128 printable ASCII characters. */
export class SessionLabel {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /** Throws VALIDATION_FAILED. */
  static create(raw: string): SessionLabel {
    if (!PRINTABLE_ASCII.test(raw)) {
      throw EdgeGatewayErrors.requestInvalid();
    }
    return new SessionLabel(raw);
  }
}
