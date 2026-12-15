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
import { S4_REDACT_PATHS } from "../../../../../shared/infrastructure/logging/redact-paths.ts";
import { GlobalErrorFilter } from "../../../../../shared/interface/http/filters/error.filter.ts";
import type { Principal } from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import { CurrentWorkspaceContext, type WorkspaceContext } from "./workspace-context.decorator.ts";

const WORKSPACE_UUID = "0b9d6f0e-5c1a-4e0b-8a52-3f1f7d2c9a41";
const USER_UUID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";

interface GuardedRequest {
  workspaceId?: string;
  principal?: Principal;
}

// Stands in for both guards: the database UUID without the `ws_` prefix, and the principal.
@Injectable()
class SetsWorkspaceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<GuardedRequest>();
    request.workspaceId = WORKSPACE_UUID;
    request.principal = { userId: USER_UUID };
    return true;
  }
}

@Injectable()
class SetsEmptyWorkspaceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<GuardedRequest>();
    request.workspaceId = "";
    request.principal = { userId: USER_UUID };
    return true;
  }
}

@Injectable()
class SetsOnlyWorkspaceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest<GuardedRequest>().workspaceId = WORKSPACE_UUID;
    return true;
  }
}

interface ContextBody {
  workspaceId: string;
  userId: string;
}

function toBody(context: WorkspaceContext): ContextBody {
  return { workspaceId: context.workspaceId.value, userId: context.userId.value };
}

@Controller()
class FixtureController {
  handlerCalls = 0;

  @Get("in-workspace")
  @UseGuards(SetsWorkspaceGuard)
  inWorkspace(@CurrentWorkspaceContext() context: WorkspaceContext): ContextBody {
    return toBody(context);
  }

  @Get("no-guard")
  noGuard(@CurrentWorkspaceContext() context: WorkspaceContext): ContextBody {
    this.handlerCalls += 1;
    return toBody(context);
  }

  @Get("empty")
  @UseGuards(SetsEmptyWorkspaceGuard)
  empty(@CurrentWorkspaceContext() context: WorkspaceContext): ContextBody {
    this.handlerCalls += 1;
    return toBody(context);
  }

  @Get("no-principal")
  @UseGuards(SetsOnlyWorkspaceGuard)
  noPrincipal(@CurrentWorkspaceContext() context: WorkspaceContext): ContextBody {
    this.handlerCalls += 1;
    return toBody(context);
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
    providers: [SetsWorkspaceGuard, SetsEmptyWorkspaceGuard, SetsOnlyWorkspaceGuard],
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
  const error: unknown = Object.fromEntries(Object.entries(body))["error"];
  if (typeof error !== "object" || error === null) {
    throw new Error("expected an error object");
  }
  return Object.fromEntries(Object.entries(error))["code"];
}

describe("CurrentWorkspaceContext", () => {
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

  it("fails, never runs the handler, when no user is signed in", async () => {
    const { nest, controller } = await build();

    const response = await nest.inject({ method: "GET", url: "/no-principal" });

    expect(response.statusCode).toBe(500);
    expect(controller.handlerCalls).toBe(0);
  });

  it("gives the handler the workspace the access guard set and the signed-in user", async () => {
    const { nest } = await build();

    const response = await nest.inject({ method: "GET", url: "/in-workspace" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ workspaceId: WORKSPACE_UUID, userId: USER_UUID });
  });
});
