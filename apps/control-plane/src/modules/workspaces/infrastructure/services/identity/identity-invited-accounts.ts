import type { RegisterInvitedUser } from "../../../../identity/index.ts";
import type {
  InvitedAccount,
  InvitedAccountRequest,
  InvitedAccounts,
} from "../../../application/ports/services/invited-accounts.port.ts";

export class IdentityInvitedAccounts implements InvitedAccounts {
  readonly #registerInvitedUser: RegisterInvitedUser;

  constructor(deps: { registerInvitedUser: RegisterInvitedUser }) {
    this.#registerInvitedUser = deps.registerInvitedUser;
  }

  async register<T>(request: InvitedAccountRequest<T>): Promise<InvitedAccount<T>> {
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
