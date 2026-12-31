import type {
  ICheckedTool,
  ICheckedToolKey,
  ICheckedTools,
} from "../../../src/application/ports/services/checked-tools.port.ts";

export class InMemoryCheckedTools implements ICheckedTools {
  readonly #entries = new Map<string, ICheckedTool>();

  find(key: ICheckedToolKey): ICheckedTool | null {
    return this.#entries.get(idOf(key)) ?? null;
  }

  save(key: ICheckedToolKey, checked: ICheckedTool): void {
    this.#entries.set(idOf(key), checked);
  }

  /** As when the tools of others push every entry out. */
  clear(): void {
    this.#entries.clear();
  }
}

function idOf({ workspaceId, upstreamId, baseUrl, toolName }: ICheckedToolKey): string {
  return JSON.stringify([workspaceId, upstreamId, baseUrl, toolName]);
}
