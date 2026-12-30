import { ErrorCodes } from "@vetoflux/errors";
import { expect, it } from "vitest";
import { UnavailableVerdictClient } from "./unavailable-verdict-client.ts";

it("never allows a call", async () => {
  await expect(new UnavailableVerdictClient().evaluate()).rejects.toMatchObject({
    code: ErrorCodes.GATEWAY_UNAVAILABLE,
  });
});
