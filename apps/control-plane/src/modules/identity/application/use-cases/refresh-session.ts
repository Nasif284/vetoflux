import { DomainError, type ErrorCode } from "@vetoflux/errors";
import { decideRefresh, successorExpiresAt } from "../../domain/refresh-token.ts";
import type { AccessTokenIssuer } from "../ports/access-tokens.ts";
import type { Clock } from "../ports/clock.ts";
import type { IdGenerator } from "../ports/id-generator.ts";
import type { IdentityUnitOfWork } from "../ports/identity-unit-of-work.ts";
import type { SecureTokenFactory } from "../ports/secure-token-factory.ts";
import type { SecurityEventLog } from "../ports/security-event-log.ts";
import { cutUserAgent, type ClientInfo, type SessionTokens } from "./start-session.ts";

export interface RefreshSessionInput {
  /** The raw token from the `vf_refresh` cookie. */
  refreshToken: string;
  client: ClientInfo;
}

type Outcome =
  | { readonly ok: true; readonly session: SessionTokens }
  | { readonly ok: false; readonly code: ErrorCode };

/**
 * Swaps a refresh token for a new one and a new access token (rotation on every use, api.md).
 *
 * A token that was already rotated and comes back again means someone else holds a copy, so
 * the whole family is revoked and the call fails with VF_REFRESH_REUSED (spec Q7). Revoked,
 * expired and unknown tokens all fail with VF_UNAUTHENTICATED (spec Q17).
 */
export class RefreshSession {
  readonly #db: IdentityUnitOfWork;
  readonly #tokens: SecureTokenFactory;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;
  readonly #accessTokens: AccessTokenIssuer;
  readonly #events: SecurityEventLog;

  constructor(deps: {
    db: IdentityUnitOfWork;
    tokens: SecureTokenFactory;
    ids: IdGenerator;
    clock: Clock;
    accessTokens: AccessTokenIssuer;
    events: SecurityEventLog;
  }) {
    this.#db = deps.db;
    this.#tokens = deps.tokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#accessTokens = deps.accessTokens;
    this.#events = deps.events;
  }

  async execute(input: RefreshSessionInput): Promise<SessionTokens> {
    const presentedHash = this.#tokens.hash(input.refreshToken);
    const now = this.#clock.now();

    const outcome = await this.#db.run(null, async (stores): Promise<Outcome> => {
      // Locks the row: of two refreshes with one token, the second waits, then sees the token
      // as rotated (reused), never as still valid.
      const record = await stores.refreshTokens.findByHashForUpdate(presentedHash);
      const decision = decideRefresh(record, now);

      if (record === null || decision !== "rotate") {
        if (record !== null && decision === "reused") {
          await stores.refreshTokens.revokeFamily(record.familyId, now);
          this.#events.refreshReuseDetected({ userId: record.userId, familyId: record.familyId });
          return { ok: false, code: "VF_REFRESH_REUSED" };
        }
        return { ok: false, code: "VF_UNAUTHENTICATED" };
      }

      const successor = this.#tokens.create();
      const successorId = this.#ids.next();
      // Same family, same expiry: refreshing never makes a session last longer (spec Q7).
      const expiresAt = successorExpiresAt(record);
      await stores.refreshTokens.insert({
        id: successorId,
        userId: record.userId,
        familyId: record.familyId,
        tokenHash: successor.hash,
        expiresAt,
        createdAt: now,
        ip: input.client.ip,
        userAgent: cutUserAgent(input.client.userAgent),
      });
      await stores.refreshTokens.markReplaced(record.id, successorId);

      const access = await this.#accessTokens.issue({ userId: record.userId, now });
      return {
        ok: true,
        session: {
          accessToken: access.token,
          accessTokenExpiresAt: access.expiresAt,
          refreshToken: successor.token,
          refreshTokenExpiresAt: expiresAt,
        },
      };
    });

    // Thrown only after the unit of work has finished: throwing inside it would roll back the
    // family revocation, and the thief's copy would keep working.
    if (!outcome.ok) {
      throw new DomainError(outcome.code, "session is not valid");
    }
    return outcome.session;
  }
}
