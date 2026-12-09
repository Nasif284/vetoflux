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

/** Test-only routes for the sign-in e2e suite, behind the real guards. */
@Module({ controllers: [AgentsFixtureController] })
export class SignInFixturesModule {}
