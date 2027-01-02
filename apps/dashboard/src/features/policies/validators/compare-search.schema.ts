import { z } from "zod";
import type { IPolicyVersionSummary } from "../interfaces/policies.interfaces.ts";

const positiveIntStringSchema = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform((value) => Number(value));

export function parseCompareVersionParam(
  raw: string | null,
  validVersionNos: ReadonlySet<number>,
): number | null {
  if (raw === null) {
    return null;
  }
  const parsed = positiveIntStringSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  return validVersionNos.has(parsed.data) ? parsed.data : null;
}

export interface ICompareSelection {
  readonly fromVersionNo: number;
  readonly toVersionNo: number;
}

export function resolveCompareSelection(
  searchParams: URLSearchParams,
  versions: readonly IPolicyVersionSummary[],
  activeVersionNo: number | null,
): ICompareSelection | null {
  const first = versions[0];
  const second = versions[1];
  if (first === undefined || second === undefined) {
    return null;
  }

  const validVersionNos = new Set(versions.map((version) => version.versionNo));
  const parsedTo = parseCompareVersionParam(searchParams.get("to"), validVersionNos);
  const parsedFrom = parseCompareVersionParam(searchParams.get("from"), validVersionNos);

  const defaultTo =
    activeVersionNo !== null && validVersionNos.has(activeVersionNo)
      ? activeVersionNo
      : first.versionNo;
  const toVersionNo = parsedTo ?? defaultTo;

  const toIndex = versions.findIndex((version) => version.versionNo === toVersionNo);
  const adjacentOlder =
    toIndex >= 0 ? (versions[toIndex + 1]?.versionNo ?? null) : null;
  const fallbackOther =
    first.versionNo !== toVersionNo ? first.versionNo : second.versionNo;
  const defaultFrom = adjacentOlder ?? fallbackOther;
  const fromVersionNo = parsedFrom ?? defaultFrom;

  return { fromVersionNo, toVersionNo };
}
