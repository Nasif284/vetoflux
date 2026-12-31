import type { ISessionToken } from "../ports/services/session-token.port.ts";
import type {
  ICheckMcpSession,
  ICheckMcpSessionInput,
} from "../ports/use-cases/check-mcp-session.use-case.port.ts";
import { openSession } from "./agent-session.ts";

export class CheckMcpSessionUseCase implements ICheckMcpSession {
  readonly #sessionToken: ISessionToken;

  constructor(deps: { sessionToken: ISessionToken }) {
    this.#sessionToken = deps.sessionToken;
  }

  execute({ access, sessionToken }: ICheckMcpSessionInput): void {
    openSession(this.#sessionToken, access, sessionToken);
  }
}
