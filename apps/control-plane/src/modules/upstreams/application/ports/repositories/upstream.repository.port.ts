import type { Upstream } from "../../../domain/entities/upstream.entity.ts";

export interface UpstreamRepository {
  /** Throws `UpstreamsErrors.upstreamNameTaken()` when a live upstream already has the name. */
  insert(upstream: Upstream): Promise<void>;
}
