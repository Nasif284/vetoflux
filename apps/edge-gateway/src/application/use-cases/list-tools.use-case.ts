import type { ToolRules } from "../../domain/services/tool-rules.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { ISessionToken } from "../ports/services/session-token.port.ts";
import type {
  IListTools,
  IListToolsInput,
  IListToolsResult,
} from "../ports/use-cases/list-tools.use-case.port.ts";
import { openSession } from "./agent-session.ts";
import { LiveTools, type ILiveToolsDeps } from "./live-tools.ts";
import { UpstreamGate, type IUpstreamGateDeps } from "./upstream-gate.ts";

export class ListToolsUseCase implements IListTools {
  readonly #sessionToken: ISessionToken;
  readonly #gate: UpstreamGate;
  readonly #liveTools: LiveTools;
  readonly #rules: ToolRules;
  readonly #clock: IClock;

  constructor(
    deps: IUpstreamGateDeps & ILiveToolsDeps & { sessionToken: ISessionToken; clock: IClock },
  ) {
    this.#sessionToken = deps.sessionToken;
    this.#gate = new UpstreamGate(deps);
    this.#liveTools = new LiveTools(deps);
    this.#rules = deps.rules;
    this.#clock = deps.clock;
  }

  async execute(input: IListToolsInput): Promise<IListToolsResult> {
    const { access, cursor, signal } = input;
    const session = openSession(this.#sessionToken, access, input.sessionToken);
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
    return { tools, nextCursor: page.nextCursor };
  }
}
