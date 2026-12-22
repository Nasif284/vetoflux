import { UpstreamsErrors } from "../errors/upstreams.errors.ts";

const NAME_PATTERN = /^[a-z0-9_-]{2,50}$/;

export class UpstreamName {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): UpstreamName {
    if (!NAME_PATTERN.test(raw)) {
      throw UpstreamsErrors.nameInvalid();
    }
    return new UpstreamName(raw);
  }

  equals(other: UpstreamName): boolean {
    return this.value === other.value;
  }
}
