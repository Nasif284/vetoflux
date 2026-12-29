import { z } from "zod";
import { ALL_STATUSES, type StatusFilter, ToolStatuses } from "../constants/tool-statuses.ts";
import type { ToolStatus } from "../interfaces/tools.interfaces.ts";

const statusFilterSchema = z.enum({ ...ToolStatuses, ALL: ALL_STATUSES });

export function parseStatusFilter(raw: string | null, fallback: StatusFilter): StatusFilter {
  return statusFilterSchema.catch(fallback).parse(raw);
}

/** Null means every status. */
export function toStatus(filter: StatusFilter): ToolStatus | null {
  return filter === ALL_STATUSES ? null : filter;
}
