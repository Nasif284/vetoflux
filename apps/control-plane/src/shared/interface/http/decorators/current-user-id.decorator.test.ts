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
import { afterEach, describe, expect, it } from "vitest";
import type { UserId } from "../../../domain/value-objects/user-id.value-object.ts";
import type { Principal } from "../guards/authentication.guard.ts";
import { CurrentUserId } from "./current-user-id.decorator.ts";

const USER_UUID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";

// Stands in for AuthenticationGuard: sets the principal the way the real guard does.
@Injectable()
class SetsPrincipalGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest<{ principal?: Principal }>().principal = {
      userId: USER_UUID,
    };
    return true;
  }
}

@Controller()
class FixtureController {
  handlerCalls = 0;

  @Get("signed-in")
  @UseGuards(SetsPrincipalGuard)
  signedIn(@CurrentUserId() userId: UserId): { userId: string } {
    return { userId: userId.value };
  }

  @Get("no-guard")
  noGuard(@CurrentUserId() userId: UserId): { userId: string } {
    this.handlerCalls += 1;
    return { userId: userId.value };
  }
}

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function build(): Promise<{ nest: NestFastifyApplication; controller: FixtureController }> {
  const moduleRef = await Test.createTestingModule({
    controllers: [FixtureController],
    providers: [SetsPrincipalGuard],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;
  return { nest: created, controller: moduleRef.get(FixtureController) };
}

describe("CurrentUserId", () => {
  it("fails the request, never runs the handler, when no principal was set", async () => {
    const { nest, controller } = await build();

    const response = await nest.inject({ method: "GET", url: "/no-guard" });

    expect(response.statusCode).toBe(500);
    expect(controller.handlerCalls).toBe(0);
  });

  it("gives the handler the signed-in user's id as a UserId", async () => {
    const { nest } = await build();

    const response = await nest.inject({ method: "GET", url: "/signed-in" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ userId: USER_UUID });
  });
});
