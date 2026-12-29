import { describe, expect, it } from "vitest";
import type { IPreviewInviteResult } from "../../../application/ports/use-cases/invites/preview-invite.use-case.port.ts";
import { toInvitePreviewResponse } from "./invite-preview.presenter.ts";

const EXPIRES = new Date("2026-12-15T10:00:00Z");

function aResult(overrides: Partial<IPreviewInviteResult> = {}): IPreviewInviteResult {
  return {
    workspaceName: "Acme",
    inviterDisplayName: "Ivy Inviter",
    email: "invitee@example.com",
    role: "approver",
    expiresAt: EXPIRES,
    accountExists: true,
    ...overrides,
  };
}

describe("toInvitePreviewResponse", () => {
  it("maps the result to the response with an ISO expiry", () => {
    expect(toInvitePreviewResponse(aResult())).toEqual({
      workspaceName: "Acme",
      inviterDisplayName: "Ivy Inviter",
      email: "invitee@example.com",
      role: "approver",
      expiresAt: "2026-12-15T10:00:00.000Z",
      accountExists: true,
    });
  });

  it("keeps a null inviter name and accountExists false", () => {
    const response = toInvitePreviewResponse(
      aResult({ inviterDisplayName: null, accountExists: false }),
    );

    expect(response.inviterDisplayName).toBeNull();
    expect(response.accountExists).toBe(false);
  });

  it("returns only the six documented fields", () => {
    const response = toInvitePreviewResponse(aResult());

    expect(Object.keys(response).sort()).toEqual([
      "accountExists",
      "email",
      "expiresAt",
      "inviterDisplayName",
      "role",
      "workspaceName",
    ]);
  });
});
