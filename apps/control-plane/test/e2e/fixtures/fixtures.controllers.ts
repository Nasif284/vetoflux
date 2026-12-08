import { Body, Controller, Get, Post } from "@nestjs/common";
import { DomainError } from "@vetoflux/errors";
import { IsString, MinLength } from "class-validator";
import "reflect-metadata";
import { Public } from "../../../src/shared/interface/http/decorators/public.decorator.ts";
import { RequireWorkspaceAction } from "../../../src/shared/interface/http/decorators/require-workspace-action.decorator.ts";
import { slowRouteGate } from "./in-flight-gate.ts";

/** The one action the fixture workspace route declares; the fake authorizer must know it. */
export const FIXTURE_ACTION = "things.read";

export class CreateAccountRequest {
  @IsString()
  name!: string;

  @IsString()
  @MinLength(12)
  password!: string;
}

@Public()
@Controller("public")
export class PublicFixtureController {
  @Get("ping")
  ping(): { pong: boolean } {
    return { pong: true };
  }
}

@Controller("me")
export class AuthenticatedFixtureController {
  @Get("ping")
  ping(): { ok: boolean } {
    return { ok: true };
  }
}

@Controller("accounts")
export class AccountFixtureController {
  @Post()
  create(@Body() body: CreateAccountRequest): { name: string } {
    return { name: body.name };
  }
}
// The tests run without emitDecoratorMetadata, so Nest cannot see the DTO class from the
// parameter type. Without this the global pipe would skip validation.
Reflect.defineMetadata(
  "design:paramtypes",
  [CreateAccountRequest],
  AccountFixtureController.prototype,
  "create",
);

@Controller("workspaces/:ws/things")
export class WorkspaceFixtureController {
  @Get()
  @RequireWorkspaceAction(FIXTURE_ACTION)
  list(): { things: string[] } {
    return { things: [] };
  }
}

@Public()
@Controller("failures")
export class FailureFixtureController {
  @Get("plain-error")
  plainError(): never {
    throw new Error("connection to 10.0.0.5 failed: password=hunter2 at /srv/app/secret.ts");
  }

  @Get("domain-error")
  domainError(): never {
    throw new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Try again shortly");
  }

  // VF_APPROVAL_PENDING is an MCP-only code: the catalog gives it no HTTP status.
  @Get("no-http-status")
  noHttpStatus(): never {
    throw new DomainError("VF_APPROVAL_PENDING", "Waiting for approval");
  }

  @Get("leaky-error")
  leakyError(): never {
    throw Object.assign(new Error("upstream rejected the login"), {
      access_token: "leaked-access-token-value",
    });
  }
}

@Public()
@Controller("slow")
export class SlowFixtureController {
  @Get()
  async hold(): Promise<{ finished: boolean }> {
    await slowRouteGate.current.pass();
    return { finished: true };
  }
}
