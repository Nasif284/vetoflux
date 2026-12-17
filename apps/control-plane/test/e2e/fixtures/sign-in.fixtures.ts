import { Controller, Get, Module } from "@nestjs/common";
import { RequireWorkspaceAction } from "../../../src/shared/interface/http/decorators/require-workspace-action.decorator.ts";

@Controller("workspaces/:ws/agents")
class AgentsFixtureController {
  @Get()
  @RequireWorkspaceAction("manage_agents")
  list(): { agents: string[] } {
    return { agents: [] };
  }
}

@Module({ controllers: [AgentsFixtureController] })
export class SignInFixturesModule {}
