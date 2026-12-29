import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import type { IUpstreamsTransaction } from "../ports/services/upstreams-transaction.port.ts";
import type {
  IGetUpstream,
  IGetUpstreamInput,
  IGetUpstreamResult,
} from "../ports/use-cases/get-upstream.use-case.port.ts";
import { checkedUpstreamId } from "./checked-upstream-id.ts";
import { toUpstreamSummary } from "../mappers/upstream-summary.mapper.ts";

export class GetUpstreamUseCase implements IGetUpstream {
  readonly #transaction: IUpstreamsTransaction;

  constructor(deps: { transaction: IUpstreamsTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: IGetUpstreamInput): Promise<IGetUpstreamResult> {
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
