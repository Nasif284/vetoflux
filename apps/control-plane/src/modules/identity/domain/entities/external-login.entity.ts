import { DomainError } from "@vetoflux/errors";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";

export type ExternalLoginProvider = "google";

// OpenID Connect: `sub` is at most 255 ASCII characters. Printable only, no spaces.
const PROVIDER_USER_ID_PATTERN = /^[\x21-\x7E]{1,255}$/;

interface ExternalLoginState {
  id: string;
  userId: UserId;
  provider: ExternalLoginProvider;
  providerUserId: string;
  createdAt: Date;
}

export interface CreateExternalLoginInput {
  id: string;
  userId: UserId;
  provider: ExternalLoginProvider;
  providerUserId: string;
  now: Date;
}

export class ExternalLogin {
  readonly #state: ExternalLoginState;

  private constructor(state: ExternalLoginState) {
    this.#state = state;
  }

  static create(input: CreateExternalLoginInput): ExternalLogin {
    if (!PROVIDER_USER_ID_PATTERN.test(input.providerUserId)) {
      throw new DomainError("VF_VALIDATION_FAILED", "Provider user ID is not valid.", {
        details: [{ field: "provider_user_id", rule: "printable_ascii_1_255" }],
      });
    }
    return new ExternalLogin({
      id: input.id,
      userId: input.userId,
      provider: input.provider,
      providerUserId: input.providerUserId,
      createdAt: new Date(input.now.getTime()),
    });
  }

  get id(): string {
    return this.#state.id;
  }

  get userId(): UserId {
    return this.#state.userId;
  }

  get provider(): ExternalLoginProvider {
    return this.#state.provider;
  }

  get providerUserId(): string {
    return this.#state.providerUserId;
  }

  get createdAt(): Date {
    return new Date(this.#state.createdAt.getTime());
  }
}
