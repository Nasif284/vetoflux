import { ConfigPublishErrors } from "../errors/config-publish.errors.ts";

const CANONICAL_DECIMAL = /^[1-9][0-9]{0,18}$/;

export class ConfigVersion {
  readonly value: bigint;

  private constructor(value: bigint) {
    this.value = value;
  }

  static create(value: bigint): ConfigVersion {
    if (value < 1n) {
      throw ConfigPublishErrors.configVersionInvalid();
    }
    return new ConfigVersion(value);
  }

  static parse(text: string): ConfigVersion {
    if (!CANONICAL_DECIMAL.test(text)) {
      throw ConfigPublishErrors.configVersionInvalid();
    }
    return new ConfigVersion(BigInt(text));
  }

  equals(other: ConfigVersion): boolean {
    return this.value === other.value;
  }

  isHigherThan(other: ConfigVersion): boolean {
    return this.value > other.value;
  }

  toString(): string {
    return this.value.toString();
  }
}
