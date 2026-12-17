import type { ExternalLogin } from "../../../domain/entities/external-login.entity.ts";

export interface ExternalLoginRepository {
  add(login: ExternalLogin): Promise<void>;
}
