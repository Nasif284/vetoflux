import { z } from "zod";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import type { UpstreamKind } from "../interfaces/upstreams.interfaces.ts";

const upstreamKindSchema = z.enum(UpstreamKinds).nullable().catch(null);

/** Null means every kind. */
export function parseUpstreamKind(raw: string | null): UpstreamKind | null {
  return upstreamKindSchema.parse(raw);
}
