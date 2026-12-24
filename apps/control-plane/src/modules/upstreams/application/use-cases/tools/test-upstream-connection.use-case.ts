import { ErrorRules } from "@vetoflux/errors";
import { Upstream } from "../../../domain/entities/upstream.entity.ts";
import { UpstreamKinds } from "../../../domain/enums/upstream-kind.enum.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import { AuthHeaderName } from "../../../domain/value-objects/auth-header-name.value-object.ts";
import { ListedTools } from "../../../domain/value-objects/listed-tools.value-object.ts";
import { UpstreamBaseUrl } from "../../../domain/value-objects/upstream-base-url.value-object.ts";
import type { ConnectionRateLimiter } from "../../ports/services/connection-rate-limiter.port.ts";
import type { UpstreamMcpClient } from "../../ports/services/upstream-mcp-client.port.ts";
import type {
  TestUpstreamConnection,
  TestUpstreamConnectionInput,
  TestUpstreamConnectionResult,
} from "../../ports/use-cases/tools/test-upstream-connection.use-case.port.ts";
import { credentialFromInput } from "../credential-from-input.ts";

/** Lists the tools of an unsaved upstream; it has no transaction, so it cannot store anything. */
export class TestUpstreamConnectionUseCase implements TestUpstreamConnection {
  readonly #rateLimiter: ConnectionRateLimiter;
  readonly #client: UpstreamMcpClient;

  constructor(deps: { rateLimiter: ConnectionRateLimiter; client: UpstreamMcpClient }) {
    this.#rateLimiter = deps.rateLimiter;
    this.#client = deps.client;
  }

  async execute(input: TestUpstreamConnectionInput): Promise<TestUpstreamConnectionResult> {
    const { workspaceId, kind, transport, authType } = input;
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

    const { allowed, retryAfterSeconds } = await this.#rateLimiter.hit(workspaceId);
    if (!allowed) {
      throw UpstreamsErrors.connectionRateLimited(retryAfterSeconds);
    }
    const answer = await this.#client.listTools({ baseUrl, transport, authHeaderName }, credential);
    if (answer.outcome === "failed") {
      throw UpstreamsErrors.upstreamSyncFailed(answer.failure);
    }
    const { definitions } = ListedTools.create(answer.tools);
    return { toolCount: definitions.length, durationMs: answer.durationMs, transport };
  }
}
