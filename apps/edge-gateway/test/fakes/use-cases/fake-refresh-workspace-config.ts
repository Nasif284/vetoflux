import type {
  IRefreshWorkspaceConfig,
  IRefreshWorkspaceConfigInput,
} from "../../../src/application/ports/use-cases/refresh-workspace-config.use-case.port.ts";
import type { WorkspaceId } from "../../../src/domain/value-objects/workspace-id.value-object.ts";

export class FakeRefreshWorkspaceConfig implements IRefreshWorkspaceConfig {
  readonly inputs: IRefreshWorkspaceConfigInput[] = [];
  readonly #failures = new Map<string | null, Error>();
  #held: Promise<void> | null = null;

  /** Without a workspace every call fails. */
  fail(error: Error, workspaceId?: WorkspaceId): void {
    this.#failures.set(workspaceId?.value ?? null, error);
  }

  recover(): void {
    this.#failures.clear();
  }

  /** Holds every later call open until the returned function is called. */
  hold(): () => void {
    let open = (): void => {};
    this.#held = new Promise<void>((resolve) => (open = resolve));
    return () => {
      this.#held = null;
      open();
    };
  }

  async execute(input: IRefreshWorkspaceConfigInput): Promise<void> {
    this.inputs.push(input);
    const failure = this.#failures.get(input.workspaceId.value) ?? this.#failures.get(null);
    await this.#held;
    if (failure !== undefined) {
      throw failure;
    }
  }
}
