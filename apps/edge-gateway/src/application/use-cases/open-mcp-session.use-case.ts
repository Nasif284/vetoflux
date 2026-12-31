import { ProtocolNegotiation } from "../../domain/services/protocol-negotiation.ts";
import type { ISessionToken } from "../ports/services/session-token.port.ts";
import type {
  IOpenedMcpSession,
  IOpenMcpSession,
  IOpenMcpSessionInput,
} from "../ports/use-cases/open-mcp-session.use-case.port.ts";
import { sessionOwnerOf } from "./agent-session.ts";
import { UpstreamGate, type IUpstreamGateDeps } from "./upstream-gate.ts";

export class OpenMcpSessionUseCase implements IOpenMcpSession {
  readonly #sessionToken: ISessionToken;
  readonly #gate: UpstreamGate;

  constructor(deps: IUpstreamGateDeps & { sessionToken: ISessionToken }) {
    this.#sessionToken = deps.sessionToken;
    this.#gate = new UpstreamGate(deps);
  }

  async execute(input: IOpenMcpSessionInput): Promise<IOpenedMcpSession> {
    const version = ProtocolNegotiation.versionToOffer(input.protocolVersion);
    const session = await this.#gate.run(input.access, input.signal, (connection) =>
      connection.initialize(version),
    );
    return {
      sessionToken: this.#sessionToken.seal(session, sessionOwnerOf(input.access)),
      protocolVersion: session.protocolVersion,
    };
  }
}
