import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import type { IRequestAuthenticator } from "./authentication.guard.ts";
import {
  DenyAllRequestAuthenticator,
  DenyAllWorkspaceAuthorizer,
} from "./deny-all.authenticators.ts";
import type { IWorkspaceAuthorizer } from "./workspace-access.guard.ts";

describe("DenyAllRequestAuthenticator", () => {
  it.each(["abc.def.ghi", "good-token", ""])(
    "rejects the token %j with VF_UNAUTHENTICATED",
    async (token) => {
      const authenticator: IRequestAuthenticator = new DenyAllRequestAuthenticator();
      const error: unknown = await authenticator.authenticate(token).then(
        () => undefined,
        (e: unknown) => e,
      );

      expect(error).toBeInstanceOf(DomainError);
      expect(error instanceof DomainError ? error.code : undefined).toBe("VF_UNAUTHENTICATED");
    },
  );
});

describe("DenyAllWorkspaceAuthorizer", () => {
  it("resolves false for any request", async () => {
    const authorizer: IWorkspaceAuthorizer = new DenyAllWorkspaceAuthorizer();

    const allowed = await authorizer.authorize({
      userId: "user-1",
      workspaceId: "0193a5b2-7c4e-7d1f-9a2b-3c4d5e6f7a8b",
      action: "read",
    });

    expect(allowed).toBe(false);
  });

  it("knows no actions", () => {
    expect(new DenyAllWorkspaceAuthorizer().knownActions()).toEqual([]);
  });
});
