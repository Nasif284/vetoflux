import { Controller, Get, Module } from "@nestjs/common";
import { RequireWorkspaceAction } from "../../../src/shared/interface/http/decorators/require-workspace-action.decorator.ts";

@Controller("workspaces/:ws/sign-in-fixture")
class WorkspaceFixtureController {
  @Get()
  @RequireWorkspaceAction("manage_agents")
  list(): { agents: string[] } {
    return { agents: [] };
  }
}

@Module({ controllers: [WorkspaceFixtureController] })
export class SignInFixturesModule {}
