import { isDeepStrictEqual } from "node:util";
import { isDomainError, type DomainError } from "@vetoflux/errors";
import type { IApprovedHashes, ITool } from "../../domain/entities/upstream.entity.ts";
import type { WorkspaceConfig } from "../../domain/entities/workspace-config.entity.ts";
import { Verdicts } from "../../domain/enums/verdict.enum.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import type { ToolRules } from "../../domain/services/tool-rules.ts";
import type { ICheckedTool, ICheckedTools } from "../ports/services/checked-tools.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IMcpSession, ISessionToken } from "../ports/services/session-token.port.ts";
import type { UpstreamAnswer } from "../ports/services/upstream-mcp.port.ts";
import type {
  ISessionFlags,
  IVerdictClient,
  IVerdictRequest,
} from "../ports/services/verdict-client.port.ts";
import type { IAuthorizedAgent } from "../ports/use-cases/authorize-agent.use-case.port.ts";
import type { ICallTool, ICallToolInput } from "../ports/use-cases/call-tool.use-case.port.ts";
import { openSession } from "./agent-session.ts";
import { checkedToolKeyOf, LiveTools, type ILiveToolsDeps } from "./live-tools.ts";
import {
  checkAgentIsThere,
  checkUpstreamIsOn,
  UpstreamGate,
  type IUpstreamGateDeps,
} from "./upstream-gate.ts";

const MAX_CHECK_AGE_MS = 60_000;
const MAX_PAGES = 20;
// Nothing stores what a session has read yet, so it is unknown.
const UNKNOWN_FLAGS: ISessionFlags = Object.freeze({ readPrivate: null, readUntrusted: null });

interface ICheckedCall {
  readonly access: IAuthorizedAgent;
  readonly session: IMcpSession;
  readonly tool: ITool;
  readonly verdictRequest: IVerdictRequest;
  /** Null when it is too long ago that the upstream was seen to offer the tool. */
  readonly toolCheck: ICheckedTool | null;
}

export class CallToolUseCase implements ICallTool {
  readonly #sessionToken: ISessionToken;
  readonly #gate: UpstreamGate;
  readonly #liveTools: LiveTools;
  readonly #checkedTools: ICheckedTools;
  readonly #rules: ToolRules;
  readonly #clock: IClock;
  readonly #verdictClient: IVerdictClient;
  readonly #verdictTimeoutMs: number;

  constructor(
    deps: IUpstreamGateDeps &
      ILiveToolsDeps & {
        sessionToken: ISessionToken;
        clock: IClock;
        verdictClient: IVerdictClient;
        verdictTimeoutMs: number;
      },
  ) {
    this.#sessionToken = deps.sessionToken;
    this.#gate = new UpstreamGate(deps);
    this.#liveTools = new LiveTools(deps);
    this.#checkedTools = deps.checkedTools;
    this.#rules = deps.rules;
    this.#clock = deps.clock;
    this.#verdictClient = deps.verdictClient;
    this.#verdictTimeoutMs = deps.verdictTimeoutMs;
  }

  async execute(input: ICallToolInput): Promise<UpstreamAnswer> {
    const { call, listener, signal } = input;
    let checked = this.#checkCall(input, input.access);
    checkAgentIsThere(signal);
    if (checked.toolCheck === null) {
      const live = await this.#checkLiveTool(input, checked.session);
      // Security: listing takes up to 15 seconds, in which the key or a grant may be revoked.
      checked = this.#checkCall(input, await input.recheckAccess(), live);
      this.#checkUnchanged(checked.tool, live.hashes);
    }
    const { access, session } = checked;
    await this.#checkVerdict(input.signal, checked.verdictRequest);
    // Security: the only place that forwards a call; there is no second try after a failure.
    return this.#gate.run(access, signal, async (connection) => {
      if (await connection.prepareCall()) {
        await this.#recheckAfterWait(input, checked);
      }
      return connection.callTool(session, call, listener);
    });
  }

  /** Every check that needs no upstream, in the order the answers promise. */
  #checkCall(
    input: ICallToolInput,
    access: IAuthorizedAgent,
    ownCheck: ICheckedTool | null = null,
  ): ICheckedCall {
    const { sessionToken, call } = input;
    const session = openSession(this.#sessionToken, access, sessionToken);
    const tool = this.#rules.checkCallable(access.grant, access.upstream, call.name);
    checkUpstreamIsOn(access.upstream);
    const toolCheck = this.#freshCheck(access, call.name, ownCheck);
    if (toolCheck !== null) {
      this.#checkUnchanged(tool, toolCheck.hashes);
    }
    const verdictRequest = verdictRequestFor(input, access, tool);
    return { access, session, tool, verdictRequest, toolCheck };
  }

  // Security: preparing takes up to 15 seconds, in which the key or the config may change.
  async #recheckAfterWait(input: ICallToolInput, judged: ICheckedCall): Promise<void> {
    const current = this.#checkCall(input, await input.recheckAccess(), judged.toolCheck);
    // Security: unknown again, so nothing shows that the upstream still offers the approved tool.
    if (current.toolCheck === null) {
      const cause = new Error("The tool check expired after the verdict");
      throw EdgeGatewayErrors.gatewayUnavailable(cause);
    }
    // Security: compares the whole request, so a field added to it later is compared too.
    if (!isDeepStrictEqual(current.verdictRequest, judged.verdictRequest)) {
      const cause = new Error("What the verdict was based on changed after it");
      throw EdgeGatewayErrors.gatewayUnavailable(cause);
    }
    checkAgentIsThere(input.signal);
  }

  // The call's own check counts too, because the tools of others can push it out of the list.
  #freshCheck(
    access: IAuthorizedAgent,
    toolName: string,
    ownCheck: ICheckedTool | null,
  ): ICheckedTool | null {
    const check = newerOf(this.#checkedTools.find(checkedToolKeyOf(access, toolName)), ownCheck);
    if (check === null) {
      return null;
    }
    const ageMs = this.#clock.now().getTime() - check.checkedAt.getTime();
    return ageMs >= 0 && ageMs <= MAX_CHECK_AGE_MS ? check : null;
  }

  #checkUnchanged(tool: ITool, live: IApprovedHashes | null): void {
    if (!this.#rules.isUnchanged(tool, live)) {
      throw EdgeGatewayErrors.toolHeld();
    }
  }

  /** Without hashes when the upstream does not list the tool, or in a way that cannot be hashed. */
  #checkLiveTool(
    { access, call, signal }: ICallToolInput,
    session: IMcpSession,
  ): Promise<ICheckedTool> {
    const listedAt = this.#clock.now();
    return this.#gate.run(access, signal, async (connection) => {
      const seenCursors = new Set<string>();
      let cursor: string | null = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const { tools, nextCursor } = await connection.listTools(session, cursor);
        const listed = this.#liveTools.record(access, tools, listedAt);
        const found = listed.find(({ name }) => name === call.name);
        if (found !== undefined) {
          return { hashes: found.hashes, checkedAt: listedAt };
        }
        if (nextCursor === null || seenCursors.has(nextCursor)) {
          break;
        }
        seenCursors.add(nextCursor);
        cursor = nextCursor;
      }
      this.#liveTools.recordMissing(access, call.name, listedAt);
      return { hashes: null, checkedAt: listedAt };
    });
  }

  async #checkVerdict(signal: AbortSignal, request: IVerdictRequest): Promise<void> {
    const verdict = await this.#askVerdict(request);
    checkAgentIsThere(signal);
    if (verdict === Verdicts.BLOCK) {
      throw EdgeGatewayErrors.policyBlocked();
    }
    // Security: anything but exactly "allow" stops the call, also a value the types do not know.
    if (verdict !== Verdicts.ALLOW) {
      throw EdgeGatewayErrors.gatewayUnavailable(new Error("The verdict is unknown"));
    }
  }

  async #askVerdict(request: IVerdictRequest): Promise<unknown> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const cause = new Error("The verdict did not come in time");
        reject(EdgeGatewayErrors.gatewayUnavailable(cause));
      }, this.#verdictTimeoutMs);
    });
    try {
      return await Promise.race([this.#evaluate(request), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  async #evaluate(request: IVerdictRequest): Promise<unknown> {
    try {
      return await this.#verdictClient.evaluate(request);
    } catch (error) {
      throw toVerdictError(error);
    }
  }
}

function newerOf(shared: ICheckedTool | null, own: ICheckedTool | null): ICheckedTool | null {
  if (shared === null || own === null) {
    return shared ?? own;
  }
  return own.checkedAt > shared.checkedAt ? own : shared;
}

// Security: the client's error may quote the arguments, so only a class name reaches the log.
function toVerdictError(error: unknown): DomainError {
  const source = isDomainError(error) ? (error.cause ?? error) : error;
  const name = source instanceof Error ? source.name : typeof source;
  return EdgeGatewayErrors.gatewayUnavailable(new Error(`The verdict client failed: ${name}`));
}

/** Throws POLICY_BLOCKED when no policy is published. */
function verdictRequestFor(
  { requestId, call, sessionLabel }: ICallToolInput,
  { config, agent, upstream }: IAuthorizedAgent,
  tool: ITool,
): IVerdictRequest {
  return {
    requestId,
    workspaceId: config.workspaceId.value,
    agentId: agent.id,
    agentName: agent.name,
    agentEnvironment: agent.environment,
    upstreamId: upstream.id,
    upstreamName: upstream.name,
    toolId: tool.id,
    toolName: tool.name,
    toolLabels: tool.labels,
    arguments: call.arguments,
    ...publishedPolicyOf(config),
    sessionLabel,
    sessionFlags: UNKNOWN_FLAGS,
  };
}

function publishedPolicyOf(
  config: WorkspaceConfig,
): Pick<IVerdictRequest, "policyVersionId" | "policyBundle"> {
  const { policyVersionId, policyBundle } = config;
  // Security: a version without its bytes cannot be judged, so it counts as no policy.
  if (!config.hasPublishedPolicy() || policyVersionId === null || policyBundle === null) {
    throw EdgeGatewayErrors.policyBlocked();
  }
  return { policyVersionId, policyBundle };
}
