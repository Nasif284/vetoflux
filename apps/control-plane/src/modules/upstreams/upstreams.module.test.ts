import { Test, type TestingModule } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { aConfig } from "../../../test/builders/config.builder.ts";
import { ConfigModule } from "../../shared/infrastructure/config/config.module.ts";
import { PrismaModule } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { ADD_UPSTREAM } from "./application/ports/use-cases/add-upstream.use-case.port.ts";
import { ARCHIVE_UPSTREAM } from "./application/ports/use-cases/archive-upstream.use-case.port.ts";
import { GET_UPSTREAM } from "./application/ports/use-cases/get-upstream.use-case.port.ts";
import { LIST_UPSTREAMS } from "./application/ports/use-cases/list-upstreams.use-case.port.ts";
import { ROTATE_UPSTREAM_CREDENTIAL } from "./application/ports/use-cases/rotate-upstream-credential.use-case.port.ts";
import { UPDATE_UPSTREAM } from "./application/ports/use-cases/update-upstream.use-case.port.ts";
import { AddUpstreamUseCase } from "./application/use-cases/add-upstream.use-case.ts";
import { ArchiveUpstreamUseCase } from "./application/use-cases/archive-upstream.use-case.ts";
import { GetUpstreamUseCase } from "./application/use-cases/get-upstream.use-case.ts";
import { ListUpstreamsUseCase } from "./application/use-cases/list-upstreams.use-case.ts";
import { RotateUpstreamCredentialUseCase } from "./application/use-cases/rotate-upstream-credential.use-case.ts";
import { UpdateUpstreamUseCase } from "./application/use-cases/update-upstream.use-case.ts";
import { UpstreamCredentialsController } from "./interface/http/controllers/upstream-credentials.controller.ts";
import { UpstreamsController } from "./interface/http/controllers/upstreams.controller.ts";
import * as upstreamsIndex from "./index.ts";
import { UpstreamsModule } from "./upstreams.module.ts";

const USE_CASES = [
  ["AddUpstream", ADD_UPSTREAM, AddUpstreamUseCase],
  ["ListUpstreams", LIST_UPSTREAMS, ListUpstreamsUseCase],
  ["GetUpstream", GET_UPSTREAM, GetUpstreamUseCase],
  ["UpdateUpstream", UPDATE_UPSTREAM, UpdateUpstreamUseCase],
  ["ArchiveUpstream", ARCHIVE_UPSTREAM, ArchiveUpstreamUseCase],
  ["RotateUpstreamCredential", ROTATE_UPSTREAM_CREDENTIAL, RotateUpstreamCredentialUseCase],
] as const;

const CONTROLLERS = [UpstreamsController, UpstreamCredentialsController] as const;

const SHARED_IMPORTS = [ConfigModule.forRoot(aConfig().build()), PrismaModule];

async function compile(): Promise<TestingModule> {
  return Test.createTestingModule({ imports: [...SHARED_IMPORTS, UpstreamsModule] }).compile();
}

describe("UpstreamsModule", () => {
  it.each(USE_CASES)("provides %s", async (_name, token, useCase) => {
    const moduleRef = await compile();

    expect(moduleRef.get(token, { strict: false })).toBeInstanceOf(useCase);
    await moduleRef.close();
  });

  it.each(CONTROLLERS.map((controller) => [controller.name, controller] as const))(
    "provides the %s",
    async (_name, controller) => {
      const moduleRef = await compile();

      expect(moduleRef.get(controller, { strict: false })).toBeInstanceOf(controller);
      await moduleRef.close();
    },
  );

  it("registers exactly these two controllers", () => {
    const controllers: unknown = Reflect.getMetadata("controllers", UpstreamsModule);

    expect(controllers).toEqual([...CONTROLLERS]);
  });

  it("imports no other module", () => {
    const imports: unknown = Reflect.getMetadata("imports", UpstreamsModule);

    expect(imports ?? []).toEqual([]);
  });

  it("index.ts exports the module", () => {
    expect(upstreamsIndex.UpstreamsModule).toBe(UpstreamsModule);
  });

  it("index.ts exports every use case token and no use case class", () => {
    const exported: Record<string, unknown> = { ...upstreamsIndex };
    for (const [, token, useCase] of USE_CASES) {
      expect(Object.values(exported)).toContain(token);
      expect(exported).not.toHaveProperty(useCase.name);
    }
  });
});
