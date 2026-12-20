import { UpstreamsErrors } from "../errors/upstreams.errors.ts";

interface CredentialVersionState {
  version: number;
  hint: string;
  kekId: string;
  isCurrent: boolean;
  createdAt: Date;
}

export type CreateCredentialVersionInput = Omit<CredentialVersionState, "isCurrent">;
export type RestoreCredentialVersionInput = CredentialVersionState;

/** Metadata of one stored credential version; never holds the plaintext or the ciphertext. */
export class CredentialVersion {
  readonly #state: CredentialVersionState;

  private constructor(state: CredentialVersionState) {
    this.#state = state;
  }

  static create(input: CreateCredentialVersionInput): CredentialVersion {
    if (!Number.isInteger(input.version) || input.version < 1) {
      throw UpstreamsErrors.credentialVersionInvalid();
    }
    return new CredentialVersion({
      ...input,
      isCurrent: true,
      createdAt: new Date(input.createdAt.getTime()),
    });
  }

  static restore(input: RestoreCredentialVersionInput): CredentialVersion {
    return new CredentialVersion({ ...input, createdAt: new Date(input.createdAt.getTime()) });
  }

  /** The version number the next credential gets: 1 for the first. */
  static nextNumber(current: CredentialVersion | null): number {
    return current === null ? 1 : current.version + 1;
  }

  get version(): number {
    return this.#state.version;
  }

  get hint(): string {
    return this.#state.hint;
  }

  get kekId(): string {
    return this.#state.kekId;
  }

  get isCurrent(): boolean {
    return this.#state.isCurrent;
  }

  get createdAt(): Date {
    return new Date(this.#state.createdAt.getTime());
  }
}
