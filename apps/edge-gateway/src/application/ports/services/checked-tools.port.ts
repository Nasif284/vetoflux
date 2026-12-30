import type { IApprovedHashes } from "../../../domain/entities/upstream.entity.ts";

export interface ICheckedToolKey {
  readonly workspaceId: string;
  readonly upstreamId: string;
  readonly baseUrl: string;
  readonly toolName: string;
}

export interface ICheckedTool {
  readonly hashes: IApprovedHashes | null;
  readonly checkedAt: Date;
}

/** The live tool definitions this process has seen lately. */
export interface ICheckedTools {
  find(key: ICheckedToolKey): ICheckedTool | null;
  save(key: ICheckedToolKey, checked: ICheckedTool): void;
}
