import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface IGrantableToolRepository {
  /** The names the upstream has no tool for; an archived tool counts as missing, a held one does not. */
  missingNames(upstreamId: UpstreamId, names: readonly string[]): Promise<string[]>;
}
