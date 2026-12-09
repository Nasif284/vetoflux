import type { RefreshToken } from "../entities/refresh-token.entity.ts";

export type RotationDecision = "rotate" | "reused" | "expired";

export const RefreshTokenRotation = {
  decide(token: RefreshToken, now: Date): RotationDecision {
    // Security: reuse is checked before expiry, so an old stolen token still revokes its family.
    if (token.replacedById !== null || token.revokedAt !== null) {
      return "reused";
    }
    const nowMs = now.getTime();
    if (nowMs >= token.expiresAt.getTime() || nowMs >= token.familyExpiresAt.getTime()) {
      return "expired";
    }
    return "rotate";
  },
};
