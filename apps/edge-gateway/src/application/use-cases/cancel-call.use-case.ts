import { UpstreamTransports } from "../../domain/enums/upstream-transport.enum.ts";
import type { ISessionToken } from "../ports/services/session-token.port.ts";
import type {
  ICancelCall,
  ICancelCallInput,
} from "../ports/use-cases/cancel-call.use-case.port.ts";
import { openSession } from "./agent-session.ts";
import { UpstreamGate, type IUpstreamGateDeps } from "./upstream-gate.ts";

export class CancelCallUseCase implements ICancelCall {
  readonly #sessionToken: ISessionToken;
  readonly #gate: UpstreamGate;

  constructor(deps: IUpstreamGateDeps & { sessionToken: ISessionToken }) {
    this.#sessionToken = deps.sessionToken;
    this.#gate = new UpstreamGate(deps);
  }

  async execute({ access, sessionToken, requestId }: ICancelCallInput): Promise<void> {
    const session = openSession(this.#sessionToken, access, sessionToken);
    // Its call ran in an upstream session of its own, which no other request can name.
    if (access.upstream.transport === UpstreamTransports.SSE) {
      return;
    }
    // Never aborted: an agent that cancels and leaves at once still wants the call to stop.
    const { signal } = new AbortController();
    await this.#gate.run(access, signal, (connection) => connection.cancel(session, requestId));
  }
}
