import type { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { IdentityErrors } from "../errors/identity.errors.ts";

export const SIGNUP_REQUEST_LIFETIME_MINUTES = 60;

const MILLISECONDS_PER_MINUTE = 60_000;

interface ISignupRequestState {
  id: string;
  email: EmailAddress;
  tokenHash: TokenHash;
  expiresAt: Date;
  usedAt: Date | null;
  requestedIp: string | null;
  createdAt: Date;
}

export type RestoreSignupRequestInput = ISignupRequestState;

export interface IIssueSignupRequestInput {
  id: string;
  email: EmailAddress;
  tokenHash: TokenHash;
  requestedIp: string | null;
  now: Date;
}

function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

export class SignupRequest {
  readonly #state: ISignupRequestState;

  private constructor(state: ISignupRequestState) {
    this.#state = state;
  }

  static issue(input: IIssueSignupRequestInput): SignupRequest {
    return new SignupRequest({
      id: input.id,
      email: input.email,
      tokenHash: input.tokenHash,
      expiresAt: new Date(
        input.now.getTime() + SIGNUP_REQUEST_LIFETIME_MINUTES * MILLISECONDS_PER_MINUTE,
      ),
      usedAt: null,
      requestedIp: input.requestedIp,
      createdAt: copyDate(input.now),
    });
  }

  static restore(input: RestoreSignupRequestInput): SignupRequest {
    return new SignupRequest({
      ...input,
      expiresAt: copyDate(input.expiresAt),
      usedAt: copyDate(input.usedAt),
      createdAt: copyDate(input.createdAt),
    });
  }

  get id(): string {
    return this.#state.id;
  }

  get email(): EmailAddress {
    return this.#state.email;
  }

  get tokenHash(): TokenHash {
    return this.#state.tokenHash;
  }

  get expiresAt(): Date {
    return copyDate(this.#state.expiresAt);
  }

  get usedAt(): Date | null {
    return copyDate(this.#state.usedAt);
  }

  get requestedIp(): string | null {
    return this.#state.requestedIp;
  }

  get createdAt(): Date {
    return copyDate(this.#state.createdAt);
  }

  isUsableAt(now: Date): boolean {
    return this.#state.usedAt === null && now.getTime() < this.#state.expiresAt.getTime();
  }

  consume(now: Date): void {
    if (!this.isUsableAt(now)) {
      throw IdentityErrors.linkInvalid();
    }
    this.#state.usedAt = copyDate(now);
  }
}
