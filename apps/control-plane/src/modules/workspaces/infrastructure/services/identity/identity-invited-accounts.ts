import type { IRegisterInvitedUser } from "../../../../identity/index.ts";
import type {
  IInvitedAccount,
  IInvitedAccountRequest,
  IInvitedAccounts,
} from "../../../application/ports/services/invited-accounts.port.ts";

export class IdentityInvitedAccounts implements IInvitedAccounts {
  readonly #registerInvitedUser: IRegisterInvitedUser;

  constructor(deps: { registerInvitedUser: IRegisterInvitedUser }) {
    this.#registerInvitedUser = deps.registerInvitedUser;
  }

  async register<T>(request: IInvitedAccountRequest<T>): Promise<IInvitedAccount<T>> {
    const { user, session, joined } = await this.#registerInvitedUser.execute({
      email: request.email.value,
      displayName: request.displayName,
      password: request.password,
      ip: request.ip,
      userAgent: request.userAgent,
      joinWorkspace: request.joinWorkspace,
    });
    return {
      user,
      session: { refreshToken: session.refreshToken, accessToken: session.accessToken },
      joined,
    };
  }
}
