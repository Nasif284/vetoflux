import { UpstreamsErrors } from "../errors/upstreams.errors.ts";

interface ICredentialVersionState {
  version: number;
  hint: string;
  kekId: string;
  isCurrent: boolean;
  createdAt: Date;
}

export type CreateCredentialVersionInput = Omit<ICredentialVersionState, "isCurrent">;
export type RestoreCredentialVersionInput = ICredentialVersionState;

export class CredentialVersion {
  readonly #state: ICredentialVersionState;

  private constructor(state: ICredentialVersionState) {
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
