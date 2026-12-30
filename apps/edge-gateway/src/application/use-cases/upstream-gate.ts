import type { Upstream } from "../../domain/entities/upstream.entity.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import type { IAnswerBytes, IAnswerOwner } from "../ports/services/answer-bytes.port.ts";
import type { ICredentialOpener } from "../ports/services/credential-opener.port.ts";
import type { IUpstreamConnection, IUpstreamMcp } from "../ports/services/upstream-mcp.port.ts";
import type { IUpstreamSlots } from "../ports/services/upstream-slots.port.ts";
import type { IAuthorizedAgent } from "../ports/use-cases/authorize-agent.use-case.port.ts";

export interface IUpstreamGateDeps {
  readonly credentialOpener: ICredentialOpener;
  readonly slots: IUpstreamSlots;
  readonly upstreamMcp: IUpstreamMcp;
  readonly answerBytes: IAnswerBytes;
}

/** The one way to an upstream: a slot first, then the credential, and both are given back. */
export class UpstreamGate {
  readonly #credentialOpener: ICredentialOpener;
  readonly #slots: IUpstreamSlots;
  readonly #upstreamMcp: IUpstreamMcp;
  readonly #answerBytes: IAnswerBytes;

  constructor(deps: IUpstreamGateDeps) {
    this.#credentialOpener = deps.credentialOpener;
    this.#slots = deps.slots;
    this.#upstreamMcp = deps.upstreamMcp;
    this.#answerBytes = deps.answerBytes;
  }

  async run<Result>(
    { agent, upstream, config }: IAuthorizedAgent,
    signal: AbortSignal,
    work: (connection: IUpstreamConnection) => Promise<Result>,
  ): Promise<Result> {
    checkUpstreamIsOn(upstream);
    checkAgentIsThere(signal);
    const owner = { workspaceId: config.workspaceId.value, agentId: agent.id };
    const release = this.#slots.acquire(owner);
    if (release === null) {
      throw EdgeGatewayErrors.gatewayUnavailable(new Error("No upstream slot is free"));
    }
    const received = this.#countReceived(owner);
    try {
      const credential = await this.#credentialOpener.open(config.workspaceId, upstream);
      checkAgentIsThere(signal);
      const connection = this.#upstreamMcp.connect({
        upstream,
        credential,
        signal,
        takeAnswerBytes: received.take,
      });
      try {
        return await work(connection);
      } finally {
        connection.close();
      }
    } finally {
      received.giveBack();
      release();
    }
  }

  #countReceived(owner: IAnswerOwner) {
    const taken: (() => void)[] = [];
    let isOver = false;
    return {
      take: (bytes: number): boolean => {
        // Bytes that come after the end would never be given back.
        const giveBack = isOver ? null : this.#answerBytes.receive(owner, bytes);
        if (giveBack === null) {
          return false;
        }
        taken.push(giveBack);
        return true;
      },
      giveBack: (): void => {
        isOver = true;
        taken.forEach((giveBack) => {
          giveBack();
        });
      },
    };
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
