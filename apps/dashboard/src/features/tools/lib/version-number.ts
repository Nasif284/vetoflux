import type { PageMeta } from "../interfaces/tools.interfaces.ts";

/** The list is newest first and versions are never deleted, so a number never changes. */
export function versionNumber({ totalItems, page, limit }: PageMeta, index: number): number {
  return totalItems - (page - 1) * limit - index;
}
