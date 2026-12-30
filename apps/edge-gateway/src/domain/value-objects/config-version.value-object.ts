import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";

const CANONICAL_DECIMAL = /^[1-9][0-9]{0,18}$/;

/** A bigint, because the version is a uint64 and may pass the range a number holds exactly. */
export class ConfigVersion {
  readonly value: bigint;

  private constructor(value: bigint) {
    this.value = value;
  }

  static create(value: bigint): ConfigVersion {
    if (value < 1n) {
      throw EdgeGatewayErrors.configInvalid("config version is below 1");
    }
    return new ConfigVersion(value);
  }

  static parse(text: string): ConfigVersion {
    if (!CANONICAL_DECIMAL.test(text)) {
      throw EdgeGatewayErrors.configInvalid("config version is not a decimal number");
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
