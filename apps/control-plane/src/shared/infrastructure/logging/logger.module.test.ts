import { createLogger } from "@vetoflux/logger";
import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { LOGGER, LoggerModule } from "./logger.module.ts";

describe("LoggerModule", () => {
  it("provides the given logger under the LOGGER token", async () => {
    const logger = createLogger({ service: "control-plane", level: "info" });

    const moduleRef = await Test.createTestingModule({
      imports: [LoggerModule.forRoot(logger)],
    }).compile();

    expect(moduleRef.get(LOGGER)).toBe(logger);
  });
});
