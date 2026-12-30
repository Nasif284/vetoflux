import type { Upstream } from "../../domain/entities/upstream.entity.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import type { ICredentialOpener } from "../ports/services/credential-opener.port.ts";
import type { IUpstreamConnection, IUpstreamMcp } from "../ports/services/upstream-mcp.port.ts";
import type { IUpstreamSlots } from "../ports/services/upstream-slots.port.ts";
import type { IAuthorizedAgent } from "../ports/use-cases/authorize-agent.use-case.port.ts";

export interface IUpstreamGateDeps {
  readonly credentialOpener: ICredentialOpener;
  readonly slots: IUpstreamSlots;
  readonly upstreamMcp: IUpstreamMcp;
}

/** The one way to an upstream: a slot first, then the credential, and both are given back. */
export class UpstreamGate {
  readonly #credentialOpener: ICredentialOpener;
  readonly #slots: IUpstreamSlots;
  readonly #upstreamMcp: IUpstreamMcp;

  constructor(deps: IUpstreamGateDeps) {
    this.#credentialOpener = deps.credentialOpener;
    this.#slots = deps.slots;
    this.#upstreamMcp = deps.upstreamMcp;
  }

  async run<Result>(
    { agent, upstream, config }: IAuthorizedAgent,
    signal: AbortSignal,
    work: (connection: IUpstreamConnection) => Promise<Result>,
  ): Promise<Result> {
    checkUpstreamIsOn(upstream);
    checkAgentIsThere(signal);
    const release = this.#slots.acquire({
      workspaceId: config.workspaceId.value,
      agentId: agent.id,
    });
    if (release === null) {
      throw EdgeGatewayErrors.gatewayUnavailable(new Error("No upstream slot is free"));
    }
    try {
      const credential = await this.#credentialOpener.open(config.workspaceId, upstream);
      checkAgentIsThere(signal);
      const connection = this.#upstreamMcp.connect({ upstream, credential, signal });
      try {
        return await work(connection);
      } finally {
        connection.close();
      }
    } finally {
      release();
    }
  }
}

export function checkUpstreamIsOn(upstream: Upstream): void {
  if (upstream.isDisabled()) {
    throw EdgeGatewayErrors.upstreamUnreachable();
  }
}

/** Throws when the agent has gone away, so nothing more is done for it. */
export function checkAgentIsThere(signal: AbortSignal): void {
  if (signal.aborted) {
    throw EdgeGatewayErrors.gatewayUnavailable(new Error("The agent closed the request"));
  }
}
