import type { ExternalLogin } from "../../../domain/entities/external-login.entity.ts";

export interface ExternalLoginRepository {
  /** Inserts an external login; VF_CONFLICT when the account or provider is already linked. */
  add(login: ExternalLogin): Promise<void>;
}
