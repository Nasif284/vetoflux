import type { ExternalLogin } from "../../../domain/entities/external-login.entity.ts";

export interface IExternalLoginRepository {
  add(login: ExternalLogin): Promise<void>;
}
