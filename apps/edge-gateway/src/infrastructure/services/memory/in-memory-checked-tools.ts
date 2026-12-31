import type {
  ICheckedTool,
  ICheckedToolKey,
  ICheckedTools,
} from "../../../application/ports/services/checked-tools.port.ts";

export class InMemoryCheckedTools implements ICheckedTools {
  readonly #maxTools: number;
  readonly #tools = new Map<string, ICheckedTool>();

  constructor({ maxTools }: { maxTools: number }) {
    this.#maxTools = maxTools;
  }

  find(key: ICheckedToolKey): ICheckedTool | null {
    const checked = this.#tools.get(idOf(key));
    return checked === undefined ? null : copyOf(checked);
  }

  save(key: ICheckedToolKey, checked: ICheckedTool): void {
    const id = idOf(key);
    // Deleted first, because set() alone would leave a known tool at its old place in the order.
    this.#tools.delete(id);
    this.#tools.set(id, copyOf(checked));
    if (this.#tools.size > this.#maxTools) {
      const [oldest] = this.#tools.keys();
      if (oldest !== undefined) {
        this.#tools.delete(oldest);
      }
    }
  }
}

function idOf({ workspaceId, upstreamId, baseUrl, toolName }: ICheckedToolKey): string {
  return JSON.stringify([workspaceId, upstreamId, baseUrl, toolName]);
}

function copyOf({ hashes, checkedAt }: ICheckedTool): ICheckedTool {
  return {
    hashes:
      hashes === null
        ? null
        : {
            descriptionHash: Uint8Array.from(hashes.descriptionHash),
            schemaHash: Uint8Array.from(hashes.schemaHash),
          },
    checkedAt: new Date(checkedAt),
  };
}
