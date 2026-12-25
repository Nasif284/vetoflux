import { UpstreamsErrors } from "../errors/upstreams.errors.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class ToolFingerprintId {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): ToolFingerprintId {
    if (!UUID_PATTERN.test(raw)) {
      throw UpstreamsErrors.toolFingerprintIdInvalid();
    }
    return new ToolFingerprintId(raw.toLowerCase());
  }

  equals(other: ToolFingerprintId): boolean {
    return this.value === other.value;
  }
}
