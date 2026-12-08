import type { ActionToken } from "../../../domain/entities/action-token.entity.ts";

export interface ActionTokenRepository {
  /** Inserts a new token row. Rejects if the id or token hash already exists. */
  add(token: ActionToken): Promise<void>;
}
