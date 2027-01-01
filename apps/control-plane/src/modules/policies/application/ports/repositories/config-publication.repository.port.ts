import type { ConfigPublicationReason } from "../../../../../shared/domain/enums/config-publication-reasons.enum.ts";

export interface IConfigPublicationRepository {
  /** Returns the new config version. Locks the workspace row, so call it after every other lock. */
  request(reason: ConfigPublicationReason): Promise<bigint>;
}
