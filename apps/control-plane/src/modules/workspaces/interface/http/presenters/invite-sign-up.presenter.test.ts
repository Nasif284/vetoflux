import { describe, expect, it } from "vitest";
import type { ISignUpWithInviteResult } from "../../../application/ports/use-cases/invites/sign-up-with-invite.use-case.port.ts";
import { toInviteSignUpResponse } from "./invite-sign-up.presenter.ts";

const NOW = new Date("2026-12-09T08:30:00Z");
const REFRESH_VALUE = "refresh-value-for-cookie-only";

function resultExpiringAt(expiresAt: Date): ISignUpWithInviteResult {
  return {
    user: {
      userId: "0193a0c9-02d1-7c3a-9f1e-2b4d5c6a7e8f",
      email: "invitee@example.com",
      displayName: "New Person",
      emailVerifiedAt: new Date("2026-12-09T08:29:00Z"),
    },
    session: {
      refreshToken: { value: REFRESH_VALUE, expiresAt: new Date("2026-12-23T08:30:00Z") },
      accessToken: { token: "access-jwt", expiresAt },
    },
    workspaceId: "0193a5e0-7b1c-7d2e-8f3a-000000000001",
    role: "viewer",
  };
}

describe("toInviteSignUpResponse", () => {
  it("maps the result to the shared session response with a usr_ id without dashes", () => {
    const response = toInviteSignUpResponse(
      resultExpiringAt(new Date("2026-12-09T08:45:00Z")),
      NOW,
    );

    expect(response).toEqual({
      user: {
        id: "usr_0193a0c902d17c3a9f1e2b4d5c6a7e8f",
        email: "invitee@example.com",
        displayName: "New Person",
        emailVerifiedAt: "2026-12-09T08:29:00.000Z",
      },
      accessToken: "access-jwt",
      tokenType: "Bearer",
      expiresIn: 900,
    });
  });

  it("never puts the refresh token in the response", () => {
    const response = toInviteSignUpResponse(
      resultExpiringAt(new Date("2026-12-09T08:45:00Z")),
      NOW,
    );

    expect(JSON.stringify(response)).not.toContain(REFRESH_VALUE);
  });

  it("rounds expiresIn down to whole seconds", () => {
    const response = toInviteSignUpResponse(
      resultExpiringAt(new Date(NOW.getTime() + 899_999)),
      NOW,
    );

    expect(response.expiresIn).toBe(899);
  });

  it.each([
    ["exactly now", NOW],
    ["already past", new Date(NOW.getTime() - 5_000)],
  ])("never gives a negative expiresIn (%s)", (_label, expiresAt) => {
    expect(toInviteSignUpResponse(resultExpiringAt(expiresAt), NOW).expiresIn).toBe(0);
  });
});
