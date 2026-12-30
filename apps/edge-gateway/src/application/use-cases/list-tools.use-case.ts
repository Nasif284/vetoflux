import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import type { ToolRules } from "../../domain/services/tool-rules.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IListCursor } from "../ports/services/list-cursor.port.ts";
import type { ISessionToken } from "../ports/services/session-token.port.ts";
import type {
  IListTools,
  IListToolsInput,
  IListToolsResult,
} from "../ports/use-cases/list-tools.use-case.port.ts";
import { openSession, sessionOwnerOf } from "./agent-session.ts";
import { LiveTools, type ILiveToolsDeps } from "./live-tools.ts";
import { UpstreamGate, type IUpstreamGateDeps } from "./upstream-gate.ts";

export class ListToolsUseCase implements IListTools {
  readonly #sessionToken: ISessionToken;
  readonly #listCursor: IListCursor;
  readonly #gate: UpstreamGate;
  readonly #liveTools: LiveTools;
  readonly #rules: ToolRules;
  readonly #clock: IClock;

  constructor(
    deps: IUpstreamGateDeps &
      ILiveToolsDeps & { sessionToken: ISessionToken; listCursor: IListCursor; clock: IClock },
  ) {
    this.#sessionToken = deps.sessionToken;
    this.#listCursor = deps.listCursor;
    this.#gate = new UpstreamGate(deps);
    this.#liveTools = new LiveTools(deps);
    this.#rules = deps.rules;
    this.#clock = deps.clock;
  }

  async execute(input: IListToolsInput): Promise<IListToolsResult> {
    const { access, signal } = input;
    const session = openSession(this.#sessionToken, access, input.sessionToken);
    const owner = sessionOwnerOf(access);
    const cursor =
      input.cursor === null ? null : this.#listCursor.open(input.cursor, owner, session);
    if (cursor === null && input.cursor !== null) {
      throw EdgeGatewayErrors.requestInvalid();
    }
    const listedAt = this.#clock.now();
    const page = await this.#gate.run(access, signal, (connection) =>
      connection.listTools(session, cursor),
    );
    const tools = this.#liveTools
      .record(access, page.tools, listedAt)
      .filter(({ name, hashes }) =>
        this.#rules.isVisible(access.grant, access.upstream, name, hashes),
      )
      .map(({ definition }) => definition);
    const nextCursor =
      page.nextCursor === null ? null : this.#listCursor.seal(page.nextCursor, owner, session);
    return { tools, nextCursor };
  }
}
