import { Controller, Get, Module } from "@nestjs/common";
import { RequireWorkspaceAction } from "../../../src/shared/interface/http/decorators/require-workspace-action.decorator.ts";

// A viewer may not do this (api.md "Roles"), so it tells a viewer from an admin.
@Controller("workspaces/:ws/agents")
class AgentsFixtureController {
  @Get()
  @RequireWorkspaceAction("manage_agents")
  list(): { agents: string[] } {
    return { agents: [] };
  }
}

// Authenticated only: no @AllowUnverified and no workspace, so an unverified session is refused.
@Controller("verified-only")
class VerifiedOnlyFixtureController {
  @Get("ping")
  ping(): { ok: boolean } {
    return { ok: true };
  }
}

/** Test-only routes for the sign-in e2e suite, behind the real guards. */
@Module({ controllers: [AgentsFixtureController, VerifiedOnlyFixtureController] })
export class SignInFixturesModule {}
