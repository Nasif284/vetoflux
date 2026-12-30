import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";

const NAME_PATTERN = /^[a-z0-9_-]{2,50}$/;

/** The upstream name an agent asked for in the URL. */
export class UpstreamName {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): UpstreamName {
    // Security: a malformed name gets the same answer as an unknown one.
    if (!NAME_PATTERN.test(raw)) {
      throw EdgeGatewayErrors.upstreamNotGranted();
    }
    return new UpstreamName(raw);
  }

  equals(other: UpstreamName): boolean {
    return this.value === other.value;
  }
}
