import { Controller, Get, Post, Req } from "@nestjs/common";
import { DomainError } from "@vetoflux/errors";
import { IsString, MinLength } from "class-validator";
import { Public } from "../../../src/shared/interface/http/decorators/public.decorator.ts";
import { ValidBody } from "../../../src/shared/interface/http/decorators/valid-body.decorator.ts";
import { WORKSPACE_ACTIONS } from "../../../src/modules/workspaces/domain/value-objects/workspace-action.value-object.ts";
import { RequireWorkspaceAction } from "../../../src/shared/interface/http/decorators/require-workspace-action.decorator.ts";
import { slowRouteGate } from "./in-flight-gate.ts";

/** The one action the fixture workspace route declares; the fake authorizer must know it. */
export const FIXTURE_ACTION = "things.read";
// What a fake authorizer must know: the app's own workspace routes declare these, and startup
// refuses a route whose action the authorizer does not know.
export const FAKE_AUTHORIZER_ACTIONS: readonly string[] = [FIXTURE_ACTION, ...WORKSPACE_ACTIONS];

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
  create(@ValidBody(CreateAccountRequest) body: CreateAccountRequest): { name: string } {
    return { name: body.name };
  }
}

/** What the server believes about the client, for the trusted-proxy tests. */
@Public()
@Controller("client")
export class ClientInfoFixtureController {
  @Get()
  info(@Req() request: { ip: string; protocol: string }): { ip: string; protocol: string } {
    return { ip: request.ip, protocol: request.protocol };
  }
}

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
