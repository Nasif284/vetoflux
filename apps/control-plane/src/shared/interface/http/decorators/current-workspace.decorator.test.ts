import {
  type CanActivate,
  Controller,
  type ExecutionContext,
  Get,
  Injectable,
  UseGuards,
} from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { S4_REDACT_PATHS } from "../../../infrastructure/logging/redact-paths.ts";
import { GlobalErrorFilter } from "../filters/error.filter.ts";
import { CurrentWorkspace } from "./current-workspace.decorator.ts";

const WORKSPACE_UUID = "0b9d6f0e-5c1a-4e0b-8a52-3f1f7d2c9a41";

// Stands in for WorkspaceAccessGuard: sets the database UUID, without the `ws_` prefix.
@Injectable()
class SetsWorkspaceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest<{ workspaceId?: string }>().workspaceId = WORKSPACE_UUID;
    return true;
  }
}

@Injectable()
class SetsEmptyWorkspaceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest<{ workspaceId?: string }>().workspaceId = "";
    return true;
  }
}

@Controller()
class FixtureController {
  handlerCalls = 0;

  @Get("in-workspace")
  @UseGuards(SetsWorkspaceGuard)
  inWorkspace(@CurrentWorkspace() workspaceId: string): { workspaceId: string } {
    return { workspaceId };
  }

  @Get("no-guard")
  noGuard(@CurrentWorkspace() workspaceId: string): { workspaceId: string } {
    this.handlerCalls += 1;
    return { workspaceId };
  }

  @Get("empty")
  @UseGuards(SetsEmptyWorkspaceGuard)
  empty(@CurrentWorkspace() workspaceId: string): { workspaceId: string } {
    this.handlerCalls += 1;
    return { workspaceId };
  }
}

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function build(): Promise<{ nest: NestFastifyApplication; controller: FixtureController }> {
  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    extraRedactPaths: S4_REDACT_PATHS,
    destination: {
      write(): void {},
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [FixtureController],
    providers: [SetsWorkspaceGuard, SetsEmptyWorkspaceGuard],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  created.useGlobalFilters(new GlobalErrorFilter(logger));
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;
  return { nest: created, controller: moduleRef.get(FixtureController) };
}

function errorCode(body: unknown): unknown {
  if (typeof body !== "object" || body === null) {
    throw new Error("expected an object body");
  }
  return Object.fromEntries(Object.entries(body))["code"];
}

describe("CurrentWorkspace", () => {
  it("fails with VF_INTERNAL, never returns undefined, when no workspace was set", async () => {
    const { nest, controller } = await build();

    const response = await nest.inject({ method: "GET", url: "/no-guard" });

    expect(response.statusCode).toBe(500);
    expect(errorCode(response.json())).toBe("VF_INTERNAL");
    expect(controller.handlerCalls).toBe(0);
  });

  it("treats an empty workspace id as absent and fails with VF_INTERNAL", async () => {
    const { nest, controller } = await build();

    const response = await nest.inject({ method: "GET", url: "/empty" });

    expect(response.statusCode).toBe(500);
    expect(errorCode(response.json())).toBe("VF_INTERNAL");
    expect(controller.handlerCalls).toBe(0);
  });

  it("gives the handler the workspace UUID the access guard set", async () => {
    const { nest } = await build();

    const response = await nest.inject({ method: "GET", url: "/in-workspace" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ workspaceId: WORKSPACE_UUID });
  });
});
