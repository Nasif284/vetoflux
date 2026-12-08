import type { ExternalLogin } from "../../../domain/entities/external-login.entity.ts";

export interface ExternalLoginRepository {
  /**
   * Inserts a new external login. Rejects with `DomainError("VF_CONFLICT")` when this provider
   * account is already linked, or the user already has a login with this provider.
   */
  add(login: ExternalLogin): Promise<void>;
}
