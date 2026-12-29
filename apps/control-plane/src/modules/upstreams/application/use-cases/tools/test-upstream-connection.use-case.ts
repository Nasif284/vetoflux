import { ErrorRules } from "@vetoflux/errors";
import { Upstream } from "../../../domain/entities/upstream.entity.ts";
import { UpstreamKinds } from "../../../domain/enums/upstream-kind.enum.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import { AuthHeaderName } from "../../../domain/value-objects/auth-header-name.value-object.ts";
import { ListedTools } from "../../../domain/value-objects/listed-tools.value-object.ts";
import { UpstreamBaseUrl } from "../../../domain/value-objects/upstream-base-url.value-object.ts";
import type { IUpstreamMcpClient } from "../../ports/services/upstream-mcp-client.port.ts";
import type {
  ITestUpstreamConnection,
  ITestUpstreamConnectionInput,
  ITestUpstreamConnectionResult,
} from "../../ports/use-cases/tools/test-upstream-connection.use-case.port.ts";
import { credentialFromInput } from "../credential-from-input.ts";
import { runLimited, type IConnectionLimits } from "./limited-connection.ts";

/** Lists the tools of an unsaved upstream; it has no transaction, so it cannot store anything. */
export class TestUpstreamConnectionUseCase implements ITestUpstreamConnection {
  readonly #limits: IConnectionLimits;
  readonly #client: IUpstreamMcpClient;

  constructor(deps: IConnectionLimits & { client: IUpstreamMcpClient }) {
    this.#limits = { slots: deps.slots, rateLimiter: deps.rateLimiter };
    this.#client = deps.client;
  }

  async execute(input: ITestUpstreamConnectionInput): Promise<ITestUpstreamConnectionResult> {
    const { workspaceId, userId, kind, transport, authType } = input;
    if (kind !== UpstreamKinds.MCP_REMOTE) {
      throw UpstreamsErrors.settingsInvalid("kind", ErrorRules.ONE_OF);
    }
    const baseUrl = UpstreamBaseUrl.create(input.baseUrl);
    const authHeaderName =
      input.authHeaderName === undefined ? null : AuthHeaderName.create(input.authHeaderName);
    const credential = credentialFromInput(authType, input.credential);
    Upstream.checkSettings({
      kind,
      provider: null,
      baseUrl,
      transport,
      authType,
      authHeaderName,
      credential,
    });

    const target = { baseUrl, transport, authHeaderName };
    return runLimited(this.#limits, { workspaceId, userId }, async () => {
      const answer = await this.#client.listTools(target, credential);
      if (answer.outcome === "failed") {
        throw UpstreamsErrors.upstreamSyncFailed(answer.failure);
      }
      const { definitions } = ListedTools.create(answer.tools);
      return { toolCount: definitions.length, durationMs: answer.durationMs, transport };
    });
  }
}
