import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  GetWorkspace,
  GetWorkspaceInput,
  GetWorkspaceResult,
} from "../../ports/use-cases/workspaces/get-workspace.use-case.port.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";

export class GetWorkspaceUseCase implements GetWorkspace {
  readonly #transaction: WorkspacesTransaction;

  constructor(deps: { transaction: WorkspacesTransaction }) {
    this.#transaction = deps.transaction;
  }

  execute(input: GetWorkspaceInput): Promise<GetWorkspaceResult> {
    const { workspaceId, userId } = input;
    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const workspace = await repositories.workspaces.findById(workspaceId);
      if (workspace === null) {
        throw WorkspacesErrors.workspaceNotFound();
      }
      const role = await repositories.memberships.findRole(workspaceId.value, userId);
      if (role === null) {
        throw WorkspacesErrors.notAllowed();
      }
      return { workspace, role };
    });
  }
}
