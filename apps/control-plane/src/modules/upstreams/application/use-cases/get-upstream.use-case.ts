import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import type { UpstreamsTransaction } from "../ports/services/upstreams-transaction.port.ts";
import type {
  GetUpstream,
  GetUpstreamInput,
  GetUpstreamResult,
} from "../ports/use-cases/get-upstream.use-case.port.ts";
import { checkedUpstreamId } from "./checked-upstream-id.ts";
import { toUpstreamSummary } from "../mappers/upstream-summary.mapper.ts";

export class GetUpstreamUseCase implements GetUpstream {
  readonly #transaction: UpstreamsTransaction;

  constructor(deps: { transaction: UpstreamsTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: GetUpstreamInput): Promise<GetUpstreamResult> {
    const upstreamId = checkedUpstreamId(input.upstreamId);
    const { workspaceId, userId } = input;

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const upstream = await repositories.upstreams.findById(workspaceId, upstreamId);
      if (upstream === null || upstream.isArchived()) {
        throw UpstreamsErrors.upstreamNotFound();
      }
      const credential = await repositories.credentials.currentFor(upstreamId);
      const grantedAgents = await repositories.grants.grantedAgents(upstreamId);
      return { ...toUpstreamSummary(upstream, credential), grantedAgents };
    });
  }
}
