import type {
  IAuthorizeAgent,
  IAuthorizeAgentInput,
  IAuthorizedAgent,
} from "../../../src/application/ports/use-cases/authorize-agent.use-case.port.ts";
import {
  aGrant,
  anAgent,
  anUpstream,
  aWorkspaceConfig,
} from "../../builders/workspace-config.builder.ts";

export function anAuthorizedAgent(): IAuthorizedAgent {
  const agent = anAgent();
  const upstream = anUpstream();
  const config = aWorkspaceConfig({ agents: [agent], upstreams: [upstream] });
  return { agent, grant: aGrant(), upstream, config };
}

export class FakeAuthorizeAgent implements IAuthorizeAgent {
  readonly inputs: IAuthorizeAgentInput[] = [];
  /** Thrown by every later call when set. */
  error: Error | null = null;
  #gate: Promise<void> = Promise.resolve();
  #onCall: (() => void)[] = [];

  async execute(input: IAuthorizeAgentInput): Promise<IAuthorizedAgent> {
    this.inputs.push(input);
    this.#onCall.splice(0).forEach((resolve) => {
      resolve();
    });
    await this.#gate;
    if (this.error !== null) {
      throw this.error;
    }
    return anAuthorizedAgent();
  }

  /** Keeps later calls open until the returned function is called. */
  hold(): () => void {
    let release = (): void => undefined;
    this.#gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return release;
  }

  /** Resolves at the next call. */
  nextCall(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.#onCall.push(resolve);
    });
  }
}
