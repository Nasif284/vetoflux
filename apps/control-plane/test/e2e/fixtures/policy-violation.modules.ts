import { Controller, Get, Module } from "@nestjs/common";
import { Public } from "../../../src/shared/interface/http/decorators/public.decorator.ts";
import { RequireWorkspaceAction } from "../../../src/shared/interface/http/decorators/require-workspace-action.decorator.ts";
import { FIXTURE_ACTION } from "./fixtures.controllers.ts";

@Controller("workspaces/:ws/orphans")
class WorkspaceRouteWithoutActionController {
  @Get()
  list(): { orphans: string[] } {
    return { orphans: [] };
  }
}

@Controller("workspaces/:ws/mystery")
class UnknownActionController {
  @Get()
  @RequireWorkspaceAction("mystery.destroy-everything")
  list(): { mystery: string[] } {
    return { mystery: [] };
  }
}

@Controller("workspaces/:ws/exposed")
class PublicWorkspaceController {
  @Get()
  @Public()
  @RequireWorkspaceAction(FIXTURE_ACTION)
  list(): { exposed: string[] } {
    return { exposed: [] };
  }
}

/** A `{ws}` route with no @RequireWorkspaceAction. */
@Module({ controllers: [WorkspaceRouteWithoutActionController] })
export class WorkspaceRouteWithoutActionModule {}

/** A `{ws}` route whose action the authorizer does not know. */
@Module({ controllers: [UnknownActionController] })
export class UnknownActionModule {}

/** A route that is both @Public and workspace-scoped. */
@Module({ controllers: [PublicWorkspaceController] })
export class PublicWorkspaceModule {}
