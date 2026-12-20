import { UpstreamsErrors } from "../errors/upstreams.errors.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class UpstreamId {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): UpstreamId {
    if (!UUID_PATTERN.test(raw)) {
      throw UpstreamsErrors.upstreamIdInvalid();
    }
    return new UpstreamId(raw.toLowerCase());
  }

  equals(other: UpstreamId): boolean {
    return this.value === other.value;
  }
}
