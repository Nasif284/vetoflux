import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";

const NAME_PATTERN = /^[a-z0-9_-]{2,50}$/;

/** The upstream name an agent asked for in the URL. */
export class UpstreamName {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): UpstreamName {
    const name = UpstreamName.parse(raw);
    // Security: a malformed name gets the same answer as an unknown one.
    if (name === null) {
      throw EdgeGatewayErrors.upstreamNotGranted();
    }
    return name;
  }

  /** Null when the name is malformed. */
  static parse(raw: string): UpstreamName | null {
    return NAME_PATTERN.test(raw) ? new UpstreamName(raw) : null;
  }

  equals(other: UpstreamName): boolean {
    return this.value === other.value;
  }
}
