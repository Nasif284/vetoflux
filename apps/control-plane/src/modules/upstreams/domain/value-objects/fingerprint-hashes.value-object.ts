import { UpstreamsErrors } from "../errors/upstreams.errors.ts";

const SHA256_LENGTH = 32;

export interface IFingerprintHashesInput {
  description: Uint8Array;
  schema: Uint8Array;
}

function checkedCopy(bytes: Uint8Array, field: string): Uint8Array {
  if (bytes.length !== SHA256_LENGTH) {
    throw UpstreamsErrors.fingerprintHashInvalid(field);
  }
  return Uint8Array.from(bytes);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.every((byte, index) => byte === b[index]);
}

/** The two SHA-256 hashes that identify one version of a tool definition. */
export class FingerprintHashes {
  readonly #description: Uint8Array;
  readonly #schema: Uint8Array;

  private constructor(description: Uint8Array, schema: Uint8Array) {
    this.#description = description;
    this.#schema = schema;
  }

  static create(input: IFingerprintHashesInput): FingerprintHashes {
    return new FingerprintHashes(
      checkedCopy(input.description, "descriptionHash"),
      checkedCopy(input.schema, "schemaHash"),
    );
  }

  get description(): Uint8Array {
    return Uint8Array.from(this.#description);
  }

  get schema(): Uint8Array {
    return Uint8Array.from(this.#schema);
  }

  equals(other: FingerprintHashes): boolean {
    return (
      sameBytes(this.#description, other.#description) && sameBytes(this.#schema, other.#schema)
    );
  }
}
