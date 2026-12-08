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
import type { Principal } from "../guards/authentication.guard.ts";
import { CurrentPrincipal } from "./current-principal.decorator.ts";

// Stands in for AuthenticationGuard: sets the principal the way the real guard does.
@Injectable()
class SetsPrincipalGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest<{ principal?: Principal }>().principal = {
      userId: "user-1",
      emailVerified: true,
    };
    return true;
  }
}

@Controller()
class FixtureController {
  @Get("signed-in")
  @UseGuards(SetsPrincipalGuard)
  signedIn(@CurrentPrincipal() principal: Principal): Principal {
    return principal;
  }

  @Get("no-guard")
  noGuard(@CurrentPrincipal() principal: Principal): Principal {
    return principal;
  }
}

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function build(): Promise<NestFastifyApplication> {
  const moduleRef = await Test.createTestingModule({
    controllers: [FixtureController],
    providers: [SetsPrincipalGuard],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;
  return created;
}

describe("CurrentPrincipal", () => {
  it("fails the request, never returns undefined, when no principal was set", async () => {
    const nest = await build();

    const response = await nest.inject({ method: "GET", url: "/no-guard" });

    expect(response.statusCode).toBe(500);
  });

  it("gives the handler the principal the authentication guard set", async () => {
    const nest = await build();

    const response = await nest.inject({ method: "GET", url: "/signed-in" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ userId: "user-1", emailVerified: true });
  });
});
