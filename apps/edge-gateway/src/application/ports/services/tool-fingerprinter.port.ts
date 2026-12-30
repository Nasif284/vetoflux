import type { IApprovedHashes } from "../../../domain/entities/upstream.entity.ts";

export interface IListedTool {
  readonly name: string;
  /** Null when the definition cannot be hashed, which counts as changed. */
  readonly hashes: IApprovedHashes | null;
  /** Only the name and the hashed fields, as the upstream sent them. */
  readonly definition: Readonly<Record<string, unknown>>;
}

export interface IToolFingerprinter {
  /** Cheap, so that only tools the config knows are hashed; null when there is no usable name. */
  nameOf(raw: unknown): string | null;
  /** `raw` is unchecked upstream data; null when it has no usable name. */
  fingerprint(raw: unknown): IListedTool | null;
}
