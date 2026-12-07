import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import type { RequestAuthenticator } from "./authentication.guard.ts";
import { DenyAllRequestAuthenticator } from "./deny-all.authenticators.ts";

describe("DenyAllRequestAuthenticator", () => {
  it.each(["abc.def.ghi", "good-token", ""])(
    "rejects the token %j with VF_UNAUTHENTICATED",
    async (token) => {
      const authenticator: RequestAuthenticator = new DenyAllRequestAuthenticator();
      const error: unknown = await authenticator
        .authenticate(token)
        .then(
          () => undefined,
          (e: unknown) => e,
        );

      expect(error).toBeInstanceOf(DomainError);
      expect(error instanceof DomainError ? error.code : undefined).toBe("VF_UNAUTHENTICATED");
    },
  );
});
